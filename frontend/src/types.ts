export type Role = 'CONSULTA' | 'ADMIN' | 'GESTOR' | 'EXECUTIVO';
export interface Executivo { id: string; nome: string; email: string; ativo: boolean }
export interface Usuario extends Executivo { perfil: Role; executivo_id: string | null; executivo_nome?: string | null }
export interface Configuracoes { email_base_cc: string; dia_envio: number; horario_envio: string; horario_lembrete: string; horario_encerramento: string; timezone: string }
export interface Totais { total: number; ativos: number; inativos: number; usuarios: number }
