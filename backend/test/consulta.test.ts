import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';

test('Consulta: semanas e relatórios sem administração ou histórico',async()=>{
  Object.assign(process.env,{NODE_ENV:'test',RADAR_SKIP_ENV_FILE:'1',LOG_LEVEL:'silent',DATABASE_URL:'postgresql://localhost/consulta_test',CORS_ORIGINS:'http://localhost:5184',SMTP_ENABLED:'false',AUTOMATION_ENABLED:'false',EMAIL_MODE:'disabled'});
  const {buildApp}=await import('../src/app.js');
  const query=async(sql:string)=>({rows:sql.includes('FROM sessoes s')?[{perfil:'CONSULTA',ativo:true,nome:'Teste'}]:[]});
  const pool={query,connect:async()=>({query,release(){}}),end:async()=>{}};
  const app=buildApp(pool,{startScheduler:false});
  const headers={cookie:'radar_session='+randomBytes(32).toString('base64url'),origin:'http://localhost:5184','x-radar-csrf':'1'};
  try{
    for(const path of ['auth/me','semanas','semanas/exportar','semanas/exportar.pdf']){
      const res=await app.inject({url:'/api/'+path,headers});
      assert.equal(res.statusCode,200,path);
      if(path.includes('exportar'))assert.match(String(res.headers['content-disposition']),/Radar_Comercial_Consolidado/);
    }
    for(const path of ['usuarios','executivos','configuracoes','historico','historico/exportar','semanas/123/auditoria']){
      assert.equal((await app.inject({url:'/api/'+path,headers})).statusCode,403,path);
    }
    for(const path of ['semanas','semanas/123/abrir','semanas/123/respostas','usuarios','radar/respostas']){
      assert.equal((await app.inject({method:'POST',url:'/api/'+path,headers,payload:{}})).statusCode,403,path);
    }
  } finally {await app.close();}
});
