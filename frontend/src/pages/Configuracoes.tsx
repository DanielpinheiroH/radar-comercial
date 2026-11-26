import { AutomationSettings } from '../automation/Automacao';
import { Link } from 'react-router-dom';
import { useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import { api } from '../api';
import { Feedback, Field, Loading, errorMessage, useResource } from '../ui';
import type { Configuracoes as Config } from '../types';
const days = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
export function Configuracoes() {
  const resource = useResource<Config>('/configuracoes'); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget)); const input = { ...fields, dia_envio: Number(fields.dia_envio) }; setError(''); setSuccess('');
    try {
      if (!(String(fields.horario_envio) < String(fields.horario_lembrete) && String(fields.horario_lembrete) < String(fields.horario_encerramento))) throw new Error('Os horários devem seguir a ordem: envio, lembrete e encerramento.');
      try { new Intl.DateTimeFormat('pt-BR', { timeZone: String(fields.timezone) }); } catch { throw new Error('Informe um fuso horário válido.'); }
      setBusy(true); await api('/configuracoes', { method: 'PATCH', body: JSON.stringify(input) }); setSuccess('Configurações salvas com sucesso.'); resource.reload();
    } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  };
  return <><div className="page-title"><h1>Configurações</h1><Link to="/automacao">Configurar automação e SMTP</Link><p>Gerencie os parâmetros operacionais do Radar Comercial.</p></div><Feedback error={error || resource.error} success={success} />{resource.loading ? <Loading /> : resource.data && <form className="settings-form" onSubmit={submit}><section className="panel form-section"><h2>Comunicação</h2><Field label="E-mail base para cópia das comunicações"><input type="email" name="email_base_cc" required maxLength={254} defaultValue={resource.data.email_base_cc} /></Field><p className="help">Este endereço receberá uma cópia dos disparos semanais, lembretes e confirmações de preenchimento.</p></section><section className="panel form-section"><h2>Operação semanal</h2><div className="form-grid"><Field label="Dia de envio"><select name="dia_envio" defaultValue={resource.data.dia_envio}>{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></Field><Field label="Horário de envio"><input type="time" name="horario_envio" required defaultValue={resource.data.horario_envio} /></Field><Field label="Horário do lembrete"><input type="time" name="horario_lembrete" required defaultValue={resource.data.horario_lembrete} /></Field><Field label="Horário de encerramento"><input type="time" name="horario_encerramento" required defaultValue={resource.data.horario_encerramento} /></Field><Field label="Fuso horário"><input name="timezone" required maxLength={100} defaultValue={resource.data.timezone} placeholder="America/Sao_Paulo" /></Field></div><p className="help">Alterações afetam somente semanas futuras ainda não programadas. Gerencie SMTP, envio e modo do formulário em Automação.</p></section><div className="form-actions"><button className="primary" disabled={busy}><Save size={17} />{busy ? 'Salvando…' : 'Salvar alterações'}</button></div></form>}<AutomationSettings /></>;
}
