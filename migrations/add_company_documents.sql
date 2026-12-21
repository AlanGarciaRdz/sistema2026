-- Catálogo de documentación administrativa RK (bancos, IMSS, legal, etc.)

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
);

CREATE INDEX IF NOT EXISTS idx_company_documents_category
  ON company_documents (category)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_company_documents_title
  ON company_documents (title);

COMMENT ON TABLE company_documents IS
  'Documentación administrativa RK: bancos, IMSS, legal, fiscales, plantillas, etc.';
