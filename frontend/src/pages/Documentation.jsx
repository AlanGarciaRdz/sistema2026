import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, FolderOpen, Plus, Search } from 'lucide-react';
import {
  getCompanyDocuments,
  createCompanyDocument,
  updateCompanyDocument,
  deleteCompanyDocument
} from '../services/api';
import Header from '../components/Header';
import Table from '../components/Table';
import Modal from '../components/Modal';
import FormInput from '../components/FormInput';
import FormSelect from '../components/FormSelect';
import Button from '../components/Button';
import Loading from '../components/Loading';
import Toast from '../components/Toast';

/** Categorías administrativas típicas de RK */
const CATEGORIES = [
  'Legal / Societario',
  'Acta constitutiva',
  'Asambleas',
  'Bancos / Estados de cuenta',
  'IMSS / Seguro social',
  'SAT / Fiscal',
  'Contratos administrativos',
  'Pólizas / Seguros',
  'Nómina / RH',
  'Permisos / Licencias',
  'Plantillas',
  'General'
];

const emptyForm = () => ({
  title: '',
  category: 'Legal / Societario',
  url: '',
  description: '',
  tags: '',
  sort_order: '0'
});

const openDriveUrl = (url) => {
  if (!url) return;
  const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  window.open(href, '_blank', 'noopener,noreferrer');
};

const Documentation = () => {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState('Todos');
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(emptyForm());
  const [saving, setSaving] = useState(false);

  const fetchDocuments = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getCompanyDocuments();
      setDocuments(res.data.data || []);
    } catch {
      setToast({ message: 'Error al cargar documentación', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const categoryOptions = useMemo(() => {
    const fromData = [...new Set(documents.map((d) => d.category).filter(Boolean))];
    const merged = [...new Set([...CATEGORIES, ...fromData])].sort((a, b) =>
      a.localeCompare(b, 'es')
    );
    return [
      { value: 'Todos', label: 'Todas las categorías' },
      ...merged.map((c) => ({ value: c, label: c }))
    ];
  }, [documents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter !== 'Todos' && doc.category !== categoryFilter) return false;
      if (!q) return true;
      const blob = [doc.title, doc.description, doc.tags, doc.category, doc.url]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [documents, categoryFilter, search]);

  const groupedCounts = useMemo(() => {
    const map = {};
    for (const doc of documents) {
      const key = doc.category || 'General';
      map[key] = (map[key] || 0) + 1;
    }
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [documents]);

  const openCreate = () => {
    setEditing(null);
    setFormData(emptyForm());
    setIsModalOpen(true);
  };

  const openEdit = (row) => {
    setEditing(row);
    setFormData({
      title: row.title || '',
      category: row.category || 'General',
      url: row.url || '',
      description: row.description || '',
      tags: row.tags || '',
      sort_order: row.sort_order != null ? String(row.sort_order) : '0'
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.url.trim()) {
      setToast({ message: 'Título y link de Drive son obligatorios', type: 'error' });
      return;
    }
    try {
      setSaving(true);
      const payload = {
        title: formData.title.trim(),
        category: formData.category || 'General',
        url: formData.url.trim(),
        description: formData.description.trim() || null,
        tags: formData.tags.trim() || null,
        sort_order: parseInt(formData.sort_order, 10) || 0
      };
      if (editing) {
        await updateCompanyDocument(editing.id, payload);
        setToast({ message: 'Documento actualizado', type: 'success' });
      } else {
        await createCompanyDocument(payload);
        setToast({ message: 'Documento agregado', type: 'success' });
      }
      setIsModalOpen(false);
      setEditing(null);
      setFormData(emptyForm());
      await fetchDocuments();
    } catch (err) {
      setToast({
        message: err?.response?.data?.error || 'Error al guardar documento',
        type: 'error'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    if (!window.confirm(`¿Archivar "${row.title}"?`)) return;
    try {
      await deleteCompanyDocument(row.id);
      setToast({ message: 'Documento archivado', type: 'success' });
      fetchDocuments();
    } catch {
      setToast({ message: 'Error al archivar', type: 'error' });
    }
  };

  const columns = [
    {
      header: 'Documento',
      accessor: 'title',
      wrap: true,
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-gray-900">{row.title}</p>
          {row.description ? (
            <p className="mt-0.5 text-xs text-gray-500 line-clamp-2">{row.description}</p>
          ) : null}
        </div>
      )
    },
    { header: 'Categoría', accessor: 'category', nowrap: true },
    {
      header: 'Etiquetas',
      accessor: 'tags',
      wrap: true,
      render: (row) => row.tags || '—'
    },
    {
      header: 'Abrir',
      accessor: 'url',
      nowrap: true,
      render: (row) => (
        <button
          type="button"
          onClick={() => openDriveUrl(row.url)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100"
          title={row.url}
        >
          <ExternalLink size={16} />
          Drive
        </button>
      )
    }
  ];

  if (loading) return <Loading />;

  return (
    <div className="p-4 sm:p-6">
      <Header title="Documentación" buttonText="+ Nuevo documento" onButtonClick={openCreate} />

      <p className="mb-4 max-w-3xl text-sm text-gray-600">
        Archivo administrativo de RK: acta constitutiva, asambleas, estados de cuenta, IMSS, SAT,
        bancos, etc. Guarda el link de Google Drive y ábrelo desde aquí.
      </p>

      {groupedCounts.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {groupedCounts.map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                categoryFilter === cat
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-gray-200 bg-white text-gray-700 hover:border-blue-300'
              }`}
            >
              <FolderOpen size={12} />
              {cat}
              <span className="opacity-80">({count})</span>
            </button>
          ))}
          {categoryFilter !== 'Todos' && (
            <button
              type="button"
              onClick={() => setCategoryFilter('Todos')}
              className="rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-500 hover:bg-gray-50"
            >
              Ver todos
            </button>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label className="mb-1 block text-xs font-medium text-gray-600">Buscar</label>
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Acta, Banorte, IMSS, noviembre 2026…"
              className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>
        <div className="sm:w-72">
          <FormSelect
            label="Categoría"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={categoryOptions}
          />
        </div>
      </div>

      {documents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
          <FolderOpen className="mx-auto mb-3 text-gray-400" size={36} />
          <p className="text-gray-800 font-medium">Aún no hay documentos</p>
          <p className="mt-1 text-sm text-gray-500">
            Agrega el primer link: por ejemplo el acta constitutiva o la carpeta de estados de cuenta.
          </p>
          <Button className="mt-4" variant="primary" onClick={openCreate}>
            <span className="inline-flex items-center gap-2">
              <Plus size={16} /> Nuevo documento
            </span>
          </Button>
        </div>
      ) : (
        <>
          <p className="mb-2 text-xs text-gray-500">
            {filtered.length} de {documents.length} documento(s)
          </p>
          <Table
            columns={columns}
            data={filtered}
            onEdit={openEdit}
            onDelete={handleDelete}
          />
        </>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditing(null);
        }}
        title={editing ? 'Editar documento' : 'Nuevo documento'}
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormInput
            label="Título"
            value={formData.title}
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            placeholder="Ej. Acta constitutiva RK / Estado de cuenta Banorte Nov 2026"
            required
          />
          <FormSelect
            label="Categoría"
            value={formData.category}
            onChange={(e) => setFormData({ ...formData, category: e.target.value })}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
          <FormInput
            label="Link de Google Drive (o URL del documento)"
            value={formData.url}
            onChange={(e) => setFormData({ ...formData, url: e.target.value })}
            placeholder="https://drive.google.com/..."
            required
          />
          <FormInput
            label="Descripción (opcional)"
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="Notas: vigencia, banco, mes, quién lo subió…"
          />
          <FormInput
            label="Etiquetas (opcional)"
            value={formData.tags}
            onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
            placeholder="Ej. 2026, banorte, noviembre"
          />
          <div className="flex justify-end gap-3 border-t pt-4">
            <Button
              variant="secondary"
              type="button"
              onClick={() => {
                setIsModalOpen(false);
                setEditing(null);
              }}
            >
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={saving}>
              {saving ? 'Guardando…' : editing ? 'Actualizar' : 'Guardar'}
            </Button>
          </div>
        </form>
      </Modal>

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
};

export default Documentation;
