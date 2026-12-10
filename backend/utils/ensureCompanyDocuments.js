const pool = require('../config/db');

let ready = false;

async function ensureCompanyDocuments() {
  if (ready) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS company_documents (
      id SERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      category VARCHAR(80) NOT NULL DEFAULT 'General',
      url TEXT NOT NULL,
      description TEXT,
      tags VARCHAR(255),
      is_active BOOLEAN DEFAULT TRUE,
      sort_order INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_company_documents_category
      ON company_documents (category)
      WHERE is_active = TRUE
  `);
  ready = true;
}

module.exports = { ensureCompanyDocuments };
