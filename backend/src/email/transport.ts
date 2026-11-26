import nodemailer from 'nodemailer';
import type { MailConfig } from './config.js';
export interface OutgoingMail {to:string[];cc:string[];subject:string;html:string;text:string;messageId:string}
export interface MailTransport {send(mail:OutgoingMail):Promise<{accepted:string[];messageId:string}>;verify():Promise<void>}
export function smtpTransport(config:MailConfig):MailTransport {
  // No socket is opened until an explicitly gated send/verify operation.
  const transport=nodemailer.createTransport({host:config.host,port:config.port,secure:config.secure,requireTLS:config.requireTLS,
    ...(config.user?{auth:{user:config.user,pass:config.password}}:{}),tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});
  return {verify:async()=>{await transport.verify();},send:async mail=>{const result=await transport.sendMail({...mail,from:{name:config.fromName,address:config.fromEmail},...(config.replyTo?{replyTo:config.replyTo}:{})});return {accepted:result.accepted.map(String),messageId:result.messageId};}};
}
export function classifyMailError(error:unknown):{status:'FALHA_TEMPORARIA'|'FALHA_DEFINITIVA'|'ENVIO_INDETERMINADO';message:string;authentication:boolean}{
  const value=error&&typeof error==='object'?error as {code?:string;command?:string;responseCode?:number}:{};
  if(['EAUTH','ENOAUTH','EOAUTH2'].includes(value.code??''))return {status:'FALHA_DEFINITIVA',message:'Falha de autenticação SMTP. Disparos suspensos.',authentication:true};
  if(value.responseCode&&value.responseCode>=500)return {status:'FALHA_DEFINITIVA',message:'Mensagem rejeitada permanentemente pelo SMTP.',authentication:false};
  if((value.responseCode&&value.responseCode>=400)||['EDNS','ECONNREFUSED'].includes(value.code??'')||['CONN','EHLO','HELO','STARTTLS','AUTH','MAIL FROM','RCPT TO'].includes(value.command??''))return {status:'FALHA_TEMPORARIA',message:'Falha antes da aceitação; nova tentativa agendada.',authentication:false};
  if(['EENVELOPE','ECONFIG','ETLS'].includes(value.code??''))return {status:'FALHA_DEFINITIVA',message:'Configuração ou destinatário incompatível com o SMTP.',authentication:false};
  return {status:'ENVIO_INDETERMINADO',message:'Não foi possível confirmar a aceitação. Não haverá repetição automática.',authentication:false};
}
