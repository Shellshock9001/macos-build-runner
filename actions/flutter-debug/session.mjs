// Flutter owns compilation, device selection and debug state. The worker
// owns this one child process; do not expose the VM service to the public.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {EventEmitter} from 'node:events';

export class FlutterDebugSession extends EventEmitter {
  constructor({executable='flutter',project,device,args=[],spawnProcess=spawn}){
    super();
    if(!project||typeof device!=='string'||!device)throw Error('Select a project and exact device');
    this.device=device;this.project=project;this.appId=null;this.ready=false;this.closed=false;
    this.pending=new Map();this.next=1;this.reloading=false;
    this.child=spawnProcess(executable,['run','--machine','--debug','-d',device,...args],{cwd:project,stdio:['pipe','pipe','pipe'],shell:false});
    this.lines=createInterface({input:this.child.stdout});
    this.lines.on('line',line=>this.receive(line));
    this.child.stderr.on('data',chunk=>this.emit('diagnostic',String(chunk)));
    this.child.on('error',error=>this.end(error));
    this.child.on('close',code=>this.end(Error('Flutter session ended ('+code+')')));
  }
  receive(line){
    let messages;try{messages=JSON.parse(line)}catch{this.emit('diagnostic',line);return}
    if(!Array.isArray(messages))return;
    for(const m of messages){
      if(!m||typeof m!=='object')continue;
      if(m.method)continue; // We did not request URL exposure or daemon-to-editor actions.
      if(m.event==='app.start'){
        const p=m.params;
        if(!p||p.deviceId!==this.device||p.mode!=='debug'||p.launchMode!=='run'||typeof p.appId!=='string'||(this.appId&&this.appId!==p.appId)){
          this.end(Error('Flutter started an unexpected app or device'));this.child.kill();return;
        }
        this.appId=p.appId;
      }
      if(m.event==='app.started'&&this.appId&&m.params?.appId===this.appId){this.ready=true;this.emit('ready',this.appId)}
      if(m.event==='app.stop'&&m.params?.appId===this.appId){this.ready=false;this.emit('stopped')}
      if(m.event)this.emit('providerEvent',m);
      const waiter=this.pending.get(m.id);
      if(waiter){this.pending.delete(m.id);clearTimeout(waiter.timer);if(m.error)waiter.reject(Error('Flutter rejected the operation'));else waiter.resolve(m.result)}
    }
  }
  end(error){
    if(this.closed)return;
    this.closed=true;this.ready=false;
    for(const w of this.pending.values()){clearTimeout(w.timer);w.reject(error)}this.pending.clear();this.emit('ended',error);
  }
  waitReady(timeout=180000){
    if(this.ready)return Promise.resolve(this.appId);
    if(this.closed)return Promise.reject(Error('Flutter session ended'));
    return new Promise((resolve,reject)=>{
      const done=(error,id)=>{clearTimeout(timer);this.off('ready',onReady);this.off('ended',onEnd);error?reject(error):resolve(id)};
      const onReady=id=>done(null,id),onEnd=error=>done(error);
      const timer=setTimeout(()=>done(Error('Flutter did not confirm launch')),timeout);
      this.once('ready',onReady);this.once('ended',onEnd);
    });
  }
  request(method,params,timeout=120000){
    if(this.closed)return Promise.reject(Error('Flutter session ended'));
    const id=this.next++;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Flutter operation outcome not confirmed'))},timeout);
      this.pending.set(id,{resolve,reject,timer});
      this.child.stdin.write(JSON.stringify([{id,method,params}])+'\n',error=>{if(error){clearTimeout(timer);this.pending.delete(id);reject(error)}});
    });
  }
  async reload({fullRestart=false}={}){
    if(!this.ready||!this.appId||this.reloading)throw Error('No ready debug session, or reload already running');
    this.reloading=true;const started=performance.now();
    try{
      let result;
      try{result=await this.request('app.restart',{appId:this.appId,fullRestart,reason:'manual',debounce:false})}
      catch(error){this.ready=false;throw error}
      if(!result||typeof result.code!=='number'){this.ready=false;throw Error('Flutter did not confirm the reload outcome')}
      if(result.code!==0)throw Error('Flutter rejected reload; correct the source and retry the existing session');
      return {appId:this.appId,deviceId:this.device,fullRestart,durationMs:Math.round(performance.now()-started),providerCode:result.code};
    }finally{this.reloading=false}
  }
  async stop(){
    if(this.closed)return;
    try{if(this.appId)await this.request('app.stop',{appId:this.appId},10000)}finally{this.child.kill();this.end(Error('Flutter session stopped'));this.lines.close()}
  }
}
