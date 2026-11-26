import { z } from 'zod';
export interface MailConfig {
  mode:'disabled'|'test'|'live';enabled:boolean;automationEnabled:boolean;individualAllowed:boolean;
  host:string;port:number;secure:boolean;requireTLS:boolean;user:string;password:string;fromName:string;fromEmail:string;replyTo:string;
  publicUrl:string;testRecipients:string[];key:Buffer|null;environment:string;databaseUrl:string;issues:string[];
}
const flag=z.enum(['true','false']).transform(value=>value==='true');
const header=z.string().max(200).refine(value=>!/[\r\n]/.test(value));
const schema=z.object({
  EMAIL_MODE:z.enum(['disabled','test','live']).default('disabled'),SMTP_ENABLED:flag.default(false),AUTOMATION_ENABLED:flag.default(false),INDIVIDUAL_LINKS_ENABLED:flag.default(false),
  SMTP_HOST:header.default(''),SMTP_PORT:z.coerce.number().int().min(1).max(65535).default(587),SMTP_SECURE:flag.default(false),SMTP_REQUIRE_TLS:flag.default(true),
  SMTP_USER:header.default(''),SMTP_PASS:z.string().default(''),SMTP_FROM_NAME:header.default('Radar Comercial | Metrópoles'),SMTP_FROM_EMAIL:header.default(''),SMTP_REPLY_TO:header.default(''),
  PUBLIC_APP_URL:z.string().default('http://localhost:5174'),SMTP_TEST_RECIPIENTS:z.string().default(''),EMAIL_ENCRYPTION_KEY:z.string().default(''),
});
export function readMailConfig(source:Record<string,string|undefined>=process.env):MailConfig {
  const parsed=schema.safeParse(source);const value=parsed.success?parsed.data:schema.parse({});
  const issues=parsed.success?[]:['Variáveis de e-mail inválidas.'];
  const validEmail=(email:string)=>z.string().email().safeParse(email).success&&!/[\r\n]/.test(email);
  const testRecipients=value.SMTP_TEST_RECIPIENTS.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(testRecipients.some(email=>!validEmail(email)))issues.push('Destinatários de teste inválidos.');
  if(!value.SMTP_HOST||!validEmail(value.SMTP_FROM_EMAIL))issues.push('Host e remetente SMTP são obrigatórios.');
  if(value.SMTP_REPLY_TO&&!validEmail(value.SMTP_REPLY_TO))issues.push('Reply-To inválido.');
  if(!!value.SMTP_USER!==!!value.SMTP_PASS)issues.push('Autenticação SMTP incompleta.');
  let publicUrl='';try{const url=new URL(value.PUBLIC_APP_URL);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error();publicUrl=url.href.replace(/\/$/,'');}catch{issues.push('URL pública inválida.');}
  let key:Buffer|null=null;if(/^[A-Za-z0-9+/]{43}=$/.test(value.EMAIL_ENCRYPTION_KEY)){const decoded=Buffer.from(value.EMAIL_ENCRYPTION_KEY,'base64');if(decoded.length===32)key=decoded;}
  if(value.EMAIL_ENCRYPTION_KEY&&!key)issues.push('Chave de criptografia inválida.');
  const environment=source.NODE_ENV??'development';
  if(value.EMAIL_MODE==='live'&&(environment!=='production'||!publicUrl.startsWith('https://')||(!value.SMTP_SECURE&&!value.SMTP_REQUIRE_TLS)))issues.push('LIVE exige produção, HTTPS e TLS obrigatório.');
  if(value.EMAIL_MODE==='test'&&!testRecipients.length)issues.push('Defina destinatários de teste autorizados.');
  return {mode:value.EMAIL_MODE,enabled:value.SMTP_ENABLED,automationEnabled:value.AUTOMATION_ENABLED,individualAllowed:value.INDIVIDUAL_LINKS_ENABLED,host:value.SMTP_HOST,port:value.SMTP_PORT,secure:value.SMTP_SECURE,requireTLS:value.SMTP_REQUIRE_TLS,user:value.SMTP_USER,password:value.SMTP_PASS,fromName:value.SMTP_FROM_NAME,fromEmail:value.SMTP_FROM_EMAIL,replyTo:value.SMTP_REPLY_TO,publicUrl,testRecipients,key,environment,databaseUrl:source.DATABASE_URL??'',issues};
}
export function isolatedDatabase(config:MailConfig) {try{return /_test$/.test(new URL(config.databaseUrl).pathname);}catch{return false;}}
export function environmentAllowed(config:MailConfig) {
  return config.mode==='test'?isolatedDatabase(config):config.mode==='live'&&config.environment==='production'&&config.publicUrl.startsWith('https://');
}
export function mailReady(config:MailConfig){return config.enabled&&config.mode!=='disabled'&&environmentAllowed(config)&&!config.issues.length;}
export function publicMailConfig(config:MailConfig){return {host:config.host,porta:config.port,conexao:config.secure?'TLS':'STARTTLS',remetente_nome:config.fromName,remetente_email:config.fromEmail,modo:config.mode.toUpperCase(),smtp_habilitado:config.enabled,disponivel:mailReady(config),problemas:config.issues,automacao_permitida:config.automationEnabled&&environmentAllowed(config),individual_permitido:config.individualAllowed&&!!config.key,destinatarios_teste:config.testRecipients};}
