import { useState, type FormEvent } from 'react';
import { Plus, Search, Pencil } from 'lucide-react';
import { api } from '../api';
import { Badge, Confirmation, Counters, Feedback, Field, Loading, Modal, Table, errorMessage, useResource } from '../ui';
import type { Executivo, Totais } from '../types';
export function Executivos() {
  const [search, setSearch] = useState(''); const [active, setActive] = useState(''); const [editing, setEditing] = useState<Executivo | 'new' | null>(null); const [status, setStatus] = useState<Executivo | null>(null); const [success, setSuccess] = useState('');
  const list = useResource<Executivo[]>(`/executivos?${new URLSearchParams({ busca: search, ...(active ? { ativo: active } : {}) })}`); const totals = useResource<Totais>('/dashboard');
  const refresh = (message: string) => { list.reload(); totals.reload(); setSuccess(message); };
  return <><div className="page-title page-title-actions"><div><h1>Executivos</h1><p>Gerencie os participantes do Radar Comercial.</p></div><button className="primary" onClick={() => setEditing('new')}><Plus size={18} />Novo executivo</button></div>
    {totals.data && <Counters values={[{ label: 'Total de executivos', value: totals.data.total }, { label: 'Executivos ativos', value: totals.data.ativos }, { label: 'Executivos inativos', value: totals.data.inativos }]} />}<Feedback error={list.error || totals.error} success={success} />
    <section className="panel"><div className="filters"><label className="search"><Search size={18} /><input aria-label="Buscar executivo por nome ou e-mail" placeholder="Buscar por nome ou e-mail" value={search} onChange={event => setSearch(event.target.value)} /></label><Field label="Status"><select value={active} onChange={event => setActive(event.target.value)}><option value="">Todos os status</option><option value="true">Ativos</option><option value="false">Inativos</option></select></Field></div>
      {list.loading ? <Loading /> : !list.error && <Table headers={['Nome', 'E-mail', 'Status', 'Ações']} empty={!list.data?.length}>{list.data?.map(executive => <tr key={executive.id}><td className="name-cell">{executive.nome}</td><td>{executive.email}</td><td><Badge active={executive.ativo} /></td><td><div className="row-actions"><button onClick={() => setEditing(executive)} aria-label={`Editar ${executive.nome}`}><Pencil size={15} />Editar</button><button onClick={() => setStatus(executive)}>{executive.ativo ? 'Inativar' : 'Ativar'}</button></div></td></tr>)}</Table>}
    </section>{editing && <ExecutiveForm current={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh('Executivo salvo com sucesso.'); }} />}
    {status && <Confirmation title={`${status.ativo ? 'Inativar' : 'Ativar'} executivo`} description={`${status.nome}: ${status.ativo ? 'o acesso do usuário vinculado será bloqueado e suas sessões serão encerradas.' : 'o executivo voltará à lista pública. O status próprio do usuário vinculado será preservado.'}`} onClose={() => setStatus(null)} onConfirm={async () => { await api(`/executivos/${status.id}/status`, { method: 'PATCH', body: JSON.stringify({ ativo: !status.ativo }) }); refresh('Status atualizado com sucesso.'); }} />}
  </>;
}
function ExecutiveForm({ current, onClose, onSaved }: { current: Executivo | null; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [pending, setPending] = useState<{ nome: string; email: string; ativo: boolean } | null>(null);
  const save = async (input: { nome: string; email: string; ativo: boolean }) => {
    setBusy(true); setError('');
    try { await api(current ? `/executivos/${current.id}` : '/executivos', { method: current ? 'PATCH' : 'POST', body: JSON.stringify(input) }); onSaved(); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); setPending(null); }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); const input = { nome: String(data.get('nome')).trim(), email: String(data.get('email')).trim(), ativo: data.get('ativo') === 'true' };
    if (!input.nome) { setError('Informe o nome completo.'); return; }
    if (current && current.ativo !== input.ativo) setPending(input); else void save(input);
  };
  return <Modal title={current ? 'Editar executivo' : 'Novo executivo'} onClose={onClose} busy={busy}><form onSubmit={submit}><Field label="Nome completo"><input name="nome" required maxLength={160} defaultValue={current?.nome} /></Field><Field label="E-mail"><input name="email" type="email" required maxLength={254} defaultValue={current?.email} /></Field><Field label="Status"><select name="ativo" defaultValue={String(current?.ativo ?? true)}><option value="true">Ativo</option><option value="false">Inativo</option></select></Field><Feedback error={error} />{pending ? <div className="inline-confirm" role="alert"><p>Confirmar alteração de status? A inativação encerra as sessões do usuário vinculado.</p><div className="form-actions"><button type="button" disabled={busy} onClick={() => setPending(null)}>Revisar</button><button type="button" className="primary" disabled={busy} onClick={() => void save(pending)}>Confirmar e salvar</button></div></div> : <div className="form-actions"><button type="button" disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar executivo'}</button></div>}</form></Modal>;
}
