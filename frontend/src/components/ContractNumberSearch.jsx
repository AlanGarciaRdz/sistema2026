import React, { useMemo, useState } from 'react';

const contractLabel = (contract) =>
  `${contract.contract_number || 'Sin folio'} · ${contract.client_name || 'Sin cliente'}`;

const matchesContractNumber = (contract, query) => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return false;
  return String(contract.contract_number || '')
    .toLowerCase()
    .includes(q);
};

const ContractNumberSearch = ({
  label,
  contracts = [],
  value,
  onChange,
  allowEmpty = true,
  emptyLabel = 'Sin contrato',
  placeholder = 'Escribe el número de contrato…',
  compact = false,
  onRefresh,
  refreshing = false
}) => {
  const [query, setQuery] = useState('');
  const selected = contracts.find((c) => String(c.id) === String(value));

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return contracts.filter((c) => matchesContractNumber(c, q)).slice(0, 12);
  }, [contracts, query]);

  const selectContract = (contractId) => {
    onChange(contractId ? String(contractId) : '');
    setQuery('');
  };

  return (
    <div className={compact ? '' : 'mb-1'}>
      {(label || onRefresh) ? (
        <div className="mb-1 flex items-center justify-between gap-2">
          {label ? (
            <label className="block text-sm font-medium text-gray-700">{label}</label>
          ) : (
            <span />
          )}
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
            >
              {refreshing ? 'Actualizando…' : 'Actualizar contratos'}
            </button>
          ) : null}
        </div>
      ) : null}

      {selected ? (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 truncate">
              {selected.contract_number || 'Sin folio'}
            </p>
            <p className="text-xs text-gray-600 truncate">
              {selected.client_name || 'Sin cliente'}
            </p>
          </div>
          {allowEmpty ? (
            <button
              type="button"
              onClick={() => selectContract('')}
              className="shrink-0 text-xs font-medium text-blue-700 hover:text-blue-900"
            >
              Quitar
            </button>
          ) : null}
        </div>
      ) : allowEmpty ? (
        <p className="mb-2 text-xs text-gray-500">{emptyLabel}</p>
      ) : null}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
      />

      {query.trim() ? (
        <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-gray-200 bg-white">
          {matches.length === 0 ? (
            <div className="px-3 py-2">
              <p className="text-sm text-amber-700">
                No hay contratos con ese número.
              </p>
              {onRefresh ? (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  className="mt-1 text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                >
                  {refreshing ? 'Actualizando…' : 'Actualizar lista de contratos'}
                </button>
              ) : null}
            </div>
          ) : (
            matches.map((contract) => {
              const active = String(contract.id) === String(value);
              return (
                <button
                  key={contract.id}
                  type="button"
                  onClick={() => selectContract(contract.id)}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-blue-50 ${
                    active ? 'bg-blue-50 font-medium text-blue-900' : 'text-gray-800'
                  }`}
                >
                  {contractLabel(contract)}
                </button>
              );
            })
          )}
        </div>
      ) : (
        <p className="mt-1 text-xs text-gray-500">Busca solo por el número de contrato.</p>
      )}
    </div>
  );
};

export default ContractNumberSearch;
