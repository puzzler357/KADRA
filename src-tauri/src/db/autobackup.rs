//! Automatic backups of the database.
//!
//! Until 0.3.1 the only copy was the one a person remembered to make in
//! Settings, and a personnel database with no copy at all is one disk failure
//! from being lost. Now the shell writes a copy itself: at start-up and then
//! every few hours of work, but no more than once per `INTERVAL`, into a
//! `backups` folder next to the database. The newest `KEEP` copies are kept.
//!
//! The copy is taken with VACUUM INTO (`Database::snapshot_to`), which reads
//! the database and is therefore allowed in every licence mode: a READ_ONLY
//! installation still deserves a backup of what it holds.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use chrono::{DateTime, Local, SecondsFormat, Utc};
use serde::Serialize;

use super::{Database, DbError};

/// Folder name, next to the database file.
pub const FOLDER: &str = "backups";
/// How many automatic copies are kept; older ones are removed.
pub const KEEP: usize = 14;
/// A new copy is made when the newest one is older than this.
pub const INTERVAL: Duration = Duration::from_secs(20 * 60 * 60);
/// How often a running app checks whether a copy is due.
pub const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

const PREFIX: &str = "kadra-auto-";
const SUFFIX: &str = ".db";

/// What Settings shows about the automatic copies.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupInfo {
    pub folder: String,
    /// Modification time of the newest copy, RFC 3339 in UTC.
    pub latest: Option<String>,
    pub count: usize,
    pub keep: usize,
}

/// Automatic copies in `dir`, newest first.
fn copies(dir: &Path) -> Vec<(PathBuf, SystemTime)> {
    let mut found: Vec<(PathBuf, SystemTime)> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter(|entry| {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    name.starts_with(PREFIX) && name.ends_with(SUFFIX)
                })
                .filter_map(|entry| {
                    let modified = entry.metadata().ok()?.modified().ok()?;
                    Some((entry.path(), modified))
                })
                .collect()
        })
        .unwrap_or_default();
    found.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.0.cmp(&a.0)));
    found
}

pub fn info(dir: &Path) -> AutoBackupInfo {
    let found = copies(dir);
    AutoBackupInfo {
        folder: dir.to_string_lossy().into_owned(),
        latest: found
            .first()
            .map(|(_, at)| DateTime::<Utc>::from(*at).to_rfc3339_opts(SecondsFormat::Secs, true)),
        count: found.len(),
        keep: KEEP,
    }
}

/// Makes a copy if the newest one is older than `INTERVAL` (or there is
/// none), then removes all but the newest `KEEP`. Returns the new copy's
/// path, or `None` when no copy was due.
pub fn run_if_due(db: &Database, dir: &Path, now: SystemTime) -> Result<Option<PathBuf>, DbError> {
    fs::create_dir_all(dir)?;
    let due = match copies(dir).first() {
        // A clock moved back makes the newest copy look "from the future";
        // that is not a reason to stop making copies.
        Some((_, at)) => now.duration_since(*at).map(|age| age >= INTERVAL).unwrap_or(true),
        None => true,
    };
    if !due {
        return Ok(None);
    }

    let stamp = DateTime::<Local>::from(now).format("%Y%m%d-%H%M%S");
    let mut target = dir.join(format!("{PREFIX}{stamp}{SUFFIX}"));
    // Two copies in the same second (tests, a restarted app) get a suffix
    // rather than failing: VACUUM INTO refuses to overwrite a file.
    let mut n = 1;
    while target.exists() {
        target = dir.join(format!("{PREFIX}{stamp}-{n}{SUFFIX}"));
        n += 1;
    }
    db.snapshot_to(&target)?;
    prune(dir);
    Ok(Some(target))
}

fn prune(dir: &Path) {
    for (path, _) in copies(dir).into_iter().skip(KEEP) {
        if let Err(error) = fs::remove_file(&path) {
            eprintln!("[Backup] could not remove {}: {error}", path.display());
        }
    }
}

/// The backups folder for a database file.
pub fn folder_for(database_file: &Path) -> PathBuf {
    database_file
        .parent()
        .map(|dir| dir.join(FOLDER))
        .unwrap_or_else(|| PathBuf::from(FOLDER))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_with_row() -> Database {
        let db = Database::open_in_memory().unwrap();
        db.execute(
            "INSERT INTO meta (key, value) VALUES ('probe', 'kept')",
            &[],
        )
        .unwrap();
        db
    }

    #[test]
    fn first_run_makes_a_readable_copy() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_row();
        let copy = run_if_due(&db, dir.path(), SystemTime::now()).unwrap().expect("a copy");
        let restored = Database::open(&copy).unwrap();
        let rows = restored.select("SELECT value FROM meta WHERE key = 'probe'", &[]).unwrap();
        assert_eq!(rows[0]["value"], "kept");
        assert_eq!(info(dir.path()).count, 1);
    }

    #[test]
    fn no_second_copy_within_the_interval() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_row();
        let now = SystemTime::now();
        assert!(run_if_due(&db, dir.path(), now).unwrap().is_some());
        assert!(run_if_due(&db, dir.path(), now + Duration::from_secs(60)).unwrap().is_none());
        assert!(run_if_due(&db, dir.path(), now + INTERVAL + Duration::from_secs(60)).unwrap().is_some());
    }

    #[test]
    fn keeps_only_the_newest_copies() {
        let dir = tempfile::tempdir().unwrap();
        // Old copies, each one interval older than the next.
        for i in 0..(KEEP + 3) {
            let path = dir.path().join(format!("{PREFIX}old-{i:02}{SUFFIX}"));
            fs::write(&path, b"x").unwrap();
            let at = SystemTime::now() - INTERVAL * (KEEP as u32 + 10 - i as u32);
            fs::File::options().write(true).open(&path).unwrap().set_modified(at).unwrap();
        }
        let db = db_with_row();
        run_if_due(&db, dir.path(), SystemTime::now()).unwrap().expect("a copy");
        let left = copies(dir.path());
        assert_eq!(left.len(), KEEP);
        // The fresh copy survives; the oldest ones are gone.
        assert!(left[0].0.file_name().unwrap().to_string_lossy().starts_with(PREFIX));
        assert!(!dir.path().join(format!("{PREFIX}old-00{SUFFIX}")).exists());
    }

    #[test]
    fn other_files_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("kadra-backup-manual.json"), b"{}").unwrap();
        let db = db_with_row();
        run_if_due(&db, dir.path(), SystemTime::now()).unwrap();
        assert!(dir.path().join("kadra-backup-manual.json").exists());
        assert_eq!(info(dir.path()).count, 1);
    }
}
