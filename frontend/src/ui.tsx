import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { api } from './api';

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
export function useResource<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    api<T>(path, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setData(value); }).catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, version]);
  return { data, error, loading, reload: () => setVersion(value => value + 1) };
}
export function Feedback({ error, success }: { error?: string; success?: string }) {
  return <>{error && <p className="feedback error" role="alert">{error}</p>}{success && <p className="feedback success" role="status">{success}</p>}</>;
}
export function Loading() { return <p className="loading" role="status"><LoaderCircle size={18} className="animate-spin" />Carregando…</p>; }
export function Badge({ active }: { active: boolean }) { return <span className={`badge ${active ? 'active' : 'inactive'}`}>{active ? 'Ativo' : 'Inativo'}</span>; }
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="field"><span>{label}</span>{children}</label>; }
export function Table({ headers, children, empty }: { headers: string[]; children: ReactNode; empty: boolean }) {
  return empty ? <div className="empty">Nenhum registro encontrado para os filtros selecionados.</div> : <div className="table-scroll"><table><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
export function Modal({ title, children, onClose, busy = false, className='' }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean;className?:string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className={`modal ${className}`} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><div className="modal-heading"><h2 id="modal-title">{title}</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={busy} onClick={onClose}><X size={20} /></button></div>{children}</dialog>;
}
export function Confirmation({ title, description, onConfirm, onClose }: { title: string; description: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <Modal title={title} onClose={onClose} busy={busy}><p>{description}</p><Feedback error={error} /><div className="form-actions"><button disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); } }}>{busy ? 'Salvando…' : 'Confirmar'}</button></div></Modal>;
}
export function Counters({ values }: { values: { label: string; value: number }[] }) { return <div className="counters">{values.map(item => <div className="counter" key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>; }
export function PasswordFields({ initialLabel = 'Nova senha', onChange }: { initialLabel?: string; onChange: (password: string, confirmation: string) => void }) {
  const [password, setPassword] = useState(''); const [confirmation, setConfirmation] = useState('');
  return <><Field label={initialLabel}><input type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={password} onChange={event => { setPassword(event.target.value); onChange(event.target.value, confirmation); }} /></Field><Field label="Confirmação da senha"><input type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={confirmation} onChange={event => { setConfirmation(event.target.value); onChange(password, event.target.value); }} /></Field><p className="help">Use pelo menos 12 caracteres, até 72 bytes em UTF-8.</p></>;
}
export function validatePassword(password: string, confirmation: string) {
  if (password !== confirmation) throw new Error('As senhas não coincidem.');
  if (password.length < 12 || new TextEncoder().encode(password).length > 72) throw new Error('Use uma senha com pelo menos 12 caracteres e até 72 bytes.');
}
