import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/db/migrate';
import { LATEST_VERSION, MIGRATIONS, T2_TEMPLATE_ID, T2_TEMPLATE_NAME } from '../../src/data/schema';

/** Свежая база в памяти — миграции не должны зависеть от файла на диске. */
const freshDb = () => new Database(':memory:');

describe('миграции схемы', () => {
  it('доводят пустую базу до текущей версии', () => {
    const db = freshDb();

    expect(runMigrations(db)).toBe(LATEST_VERSION);

    const applied = db.prepare('SELECT version FROM _migrations ORDER BY version').all() as { version: number }[];
    expect(applied.map(r => r.version)).toEqual(MIGRATIONS.map(m => m.version));
  });

  it('идемпотентны: повторный прогон ничего не добавляет', () => {
    const db = freshDb();
    runMigrations(db);
    const firstCount = (db.prepare('SELECT count(*) as c FROM _migrations').get() as { c: number }).c;

    // Прежняя схема глушила ошибку ALTER TABLE через try/catch; здесь второй
    // прогон обязан отработать штатно и ничего не изменить.
    expect(runMigrations(db)).toBe(LATEST_VERSION);
    const secondCount = (db.prepare('SELECT count(*) as c FROM _migrations').get() as { c: number }).c;

    expect(secondCount).toBe(firstCount);
  });

  it('создают все таблицы и колонки, на которые рассчитывает приложение', () => {
    const db = freshDb();
    runMigrations(db);

    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(r => r.name),
    );
    for (const table of ['users', 'employees', 'departments', 'positions', 'templates', 'timesheets', 'archives',
      'candidates', 'time_off_requests', 'checklist_tasks', 'goals', 'reviews', 'movements', 'audit_log',
      'report_presets', 'backups', 'kb_categories', 'kb_articles', 'meta',
      'employee_cards', 'employee_education', 'employee_family_members']) {
      expect(tables.has(table), `нет таблицы ${table}`).toBe(true);
    }

    const employeeColumns = new Set(
      (db.prepare('PRAGMA table_info(employees)').all() as { name: string }[]).map(c => c.name),
    );
    for (const column of ['tab_number', 'birth_date', 'payment_type', 'salary', 'rate']) {
      expect(employeeColumns.has(column), `нет колонки ${column}`).toBe(true);
    }
  });

  it('догоняют базу, созданную до появления миграций', () => {
    const db = freshDb();
    // Имитируем старую базу: таблица есть, служебной _migrations нет,
    // часть колонок уже добавлена вручную прежним кодом.
    db.exec(`
      CREATE TABLE employees (
        id TEXT PRIMARY KEY, full_name TEXT NOT NULL, position TEXT NOT NULL,
        department TEXT NOT NULL, status TEXT NOT NULL, hire_date TEXT NOT NULL,
        birth_date TEXT
      );
    `);
    db.prepare('INSERT INTO employees (id, full_name, position, department, status, hire_date) VALUES (?, ?, ?, ?, ?, ?)')
      .run('1', 'Старый Сотрудник', 'Инженер', 'IT', 'active', '2020-01-01');

    expect(runMigrations(db)).toBe(LATEST_VERSION);

    const columns = new Set((db.prepare('PRAGMA table_info(employees)').all() as { name: string }[]).map(c => c.name));
    expect(columns.has('tab_number')).toBe(true);
    expect(columns.has('birth_date')).toBe(true);

    // Данные на месте: миграция добавляет колонки, а не пересоздаёт таблицу.
    const row = db.prepare('SELECT full_name FROM employees WHERE id = ?').get('1') as { full_name: string };
    expect(row.full_name).toBe('Старый Сотрудник');
  });

  it('заводят личные карточки существующим сотрудникам с разобранным ФИО', () => {
    const db = freshDb();
    // База версии 9 с сотрудниками разного вида ФИО.
    for (const m of MIGRATIONS.filter(m => m.version <= 9)) {
      for (const step of m.steps) {
        if (step.kind === 'sql') db.exec(step.sql);
        else {
          const cols = (db.prepare(`PRAGMA table_info(${step.table})`).all() as { name: string }[]).map(c => c.name);
          if (!cols.includes(step.column)) db.exec(`ALTER TABLE ${step.table} ADD COLUMN ${step.column} ${step.definition}`);
        }
      }
    }
    db.exec('CREATE TABLE _migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
    for (const m of MIGRATIONS.filter(m => m.version <= 9)) {
      db.prepare('INSERT INTO _migrations VALUES (?, ?, ?)').run(m.version, m.name, 'x');
    }
    const insert = db.prepare('INSERT INTO employees (id, full_name, position, department, status, hire_date) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run('a', 'Иванов Иван Иванович', 'Инженер', 'IT', 'active', '2020-01-01');
    insert.run('b', '  Annaýew   Aman Berdi ogly ', 'Инженер', 'IT', 'active', '2021-02-03');
    insert.run('c', 'Петров', 'Инженер', 'IT', 'active', '2022-03-04');
    insert.run('d', 'Şirow Serdar', 'Инженер', 'IT', 'active', '2023-04-05');

    expect(runMigrations(db)).toBe(LATEST_VERSION);

    const card = (id: string) => db.prepare('SELECT * FROM employee_cards WHERE id = ?').get(id) as Record<string, unknown>;
    expect(card('a')).toMatchObject({ employee_id: 'a', last_name: 'Иванов', first_name: 'Иван', middle_name: 'Иванович', alphabet_letter: 'И', card_filled_date: '2020-01-01' });
    expect(card('b')).toMatchObject({ last_name: 'Annaýew', first_name: 'Aman', middle_name: 'Berdi ogly', alphabet_letter: 'A' });
    expect(card('c')).toMatchObject({ last_name: 'Петров', first_name: null, middle_name: null });
    expect(card('d')).toMatchObject({ last_name: 'Şirow', first_name: 'Serdar', middle_name: null, alphabet_letter: 'Ş' });

    // Сотрудники не тронуты.
    const row = db.prepare('SELECT full_name FROM employees WHERE id = ?').get('b') as { full_name: string };
    expect(row.full_name).toBe('  Annaýew   Aman Berdi ogly ');
  });

  it('добавляют системный шаблон «Личная карточка (форма Т-2)»', () => {
    const db = freshDb();
    runMigrations(db);
    const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(T2_TEMPLATE_ID) as { name: string; blocks: string };
    expect(row.name).toBe(T2_TEMPLATE_NAME);
    const blocks = JSON.parse(row.blocks);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('t2');
    expect(JSON.parse(blocks[0].content)).toEqual({ rotation: 90 });
  });
});
