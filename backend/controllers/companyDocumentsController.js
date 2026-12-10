const pool = require('../config/db');
const { ensureCompanyDocuments } = require('../utils/ensureCompanyDocuments');

const normalizeUrl = (url) => {
  const raw = String(url || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
};

const getAllDocuments = async (req, res) => {
  try {
    await ensureCompanyDocuments();
    const { category, q } = req.query;
    const params = [];
    const where = ['is_active = TRUE'];

    if (category && String(category).trim() && category !== 'Todos') {
      params.push(String(category).trim());
      where.push(`category = $${params.length}`);
    }
    if (q && String(q).trim()) {
      params.push(`%${String(q).trim().toLowerCase()}%`);
      where.push(
        `(LOWER(title) LIKE $${params.length} OR LOWER(COALESCE(description, '')) LIKE $${params.length} OR LOWER(COALESCE(tags, '')) LIKE $${params.length} OR LOWER(category) LIKE $${params.length})`
      );
    }

    const result = await pool.query(
      `SELECT * FROM company_documents
       WHERE ${where.join(' AND ')}
       ORDER BY category ASC, sort_order ASC, title ASC`,
      params
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error fetching company documents:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const getDocumentById = async (req, res) => {
  try {
    await ensureCompanyDocuments();
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM company_documents WHERE id = $1', [id]);
    if (!result.rows.length) {
      return res.status(404).json({ success: false, error: 'Documento no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error fetching company document:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const createDocument = async (req, res) => {
  try {
    await ensureCompanyDocuments();
    const { title, category, url, description, tags, sort_order } = req.body;
    const cleanTitle = String(title || '').trim();
    const cleanUrl = normalizeUrl(url);
    if (!cleanTitle) {
      return res.status(400).json({ success: false, error: 'El título es obligatorio' });
    }
    if (!cleanUrl) {
      return res.status(400).json({ success: false, error: 'La URL de Drive / documento es obligatoria' });
    }

    const result = await pool.query(
      `INSERT INTO company_documents (
        title, category, url, description, tags, sort_order
      ) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *`,
      [
        cleanTitle,
        String(category || 'General').trim() || 'General',
        cleanUrl,
        description ? String(description).trim() : null,
        tags ? String(tags).trim() : null,
        Number.isFinite(parseInt(sort_order, 10)) ? parseInt(sort_order, 10) : 0
      ]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error creating company document:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const updateDocument = async (req, res) => {
  try {
    await ensureCompanyDocuments();
    const { id } = req.params;
    const { title, category, url, description, tags, sort_order, is_active } = req.body;
    const cleanTitle = String(title || '').trim();
    const cleanUrl = normalizeUrl(url);
    if (!cleanTitle) {
      return res.status(400).json({ success: false, error: 'El título es obligatorio' });
    }
    if (!cleanUrl) {
      return res.status(400).json({ success: false, error: 'La URL de Drive / documento es obligatoria' });
    }

    const result = await pool.query(
      `UPDATE company_documents SET
        title = $1,
        category = $2,
        url = $3,
        description = $4,
        tags = $5,
        sort_order = $6,
        is_active = COALESCE($7, is_active),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
      RETURNING *`,
      [
        cleanTitle,
        String(category || 'General').trim() || 'General',
        cleanUrl,
        description ? String(description).trim() : null,
        tags ? String(tags).trim() : null,
        Number.isFinite(parseInt(sort_order, 10)) ? parseInt(sort_order, 10) : 0,
        typeof is_active === 'boolean' ? is_active : null,
        id
      ]
    );
    if (!result.rows.length) {
      return res.status(404).json({ success: false, error: 'Documento no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Error updating company document:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

const deleteDocument = async (req, res) => {
  try {
    await ensureCompanyDocuments();
    const { id } = req.params;
    // Soft delete: se conserva el registro
    const result = await pool.query(
      `UPDATE company_documents
       SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (!result.rows.length) {
      return res.status(404).json({ success: false, error: 'Documento no encontrado' });
    }
    res.json({ success: true, data: result.rows[0], message: 'Documento archivado' });
  } catch (error) {
    console.error('Error deleting company document:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

module.exports = {
  getAllDocuments,
  getDocumentById,
  createDocument,
  updateDocument,
  deleteDocument
};
