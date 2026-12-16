import {FlutterDebugSession} from '../actions/flutter-debug/session.mjs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const project=path.resolve(process.argv[2]);const output=path.resolve('out/flutter-evidence');await mkdir(output,{recursive:true});
const main=path.join(project,'lib/main.dart');
const source=`import 'package:flutter/material.dart';
void main() => runApp(const MaterialApp(home: Probe()));
class Probe extends StatefulWidget {
  const Probe({super.key});
  @override State<Probe> createState() => ProbeState();
}
class ProbeState extends State<Probe> {
  final stamp = DateTime.now().microsecondsSinceEpoch;
  @override Widget build(BuildContext context) {
    debugPrint('SMILE_PROBE_INITIAL $stamp');
    return const Scaffold(body: Center(child: Text('Before reload')));
  }
}`;
await writeFile(main,source);
const logs=[];
const session=new FlutterDebugSession({project,device:'chrome',args:['--web-hostname=127.0.0.1','--web-browser-flag=--headless','--web-browser-flag=--no-sandbox']});
session.on('diagnostic',line=>{logs.push(line);console.log(line)});
session.on('providerEvent',event=>{if(event.event==='app.log'||event.event==='daemon.log'){const line=event.params?.log||'';logs.push(line);console.log(line)}});
async function stamp(marker){
  const until=Date.now()+45000;
  while(Date.now()<until){for(const log of logs){const m=log.match(new RegExp(marker+' (\\d+)'));if(m)return m[1]}await new Promise(r=>setTimeout(r,100))}
  throw Error('No application-observed state marker: '+marker);
}
try{
  await session.waitReady(300000);const before=await stamp('SMILE_PROBE_INITIAL');
  await writeFile(main,source.replace('SMILE_PROBE_INITIAL','SMILE_PROBE_MODIFIED').replace('Before reload','After reload'));
  const receipt=await session.reload();const after=await stamp('SMILE_PROBE_MODIFIED');assert.equal(before,after,'Hot reload must preserve the State instance');
  await writeFile(path.join(output,'measurement.json'),JSON.stringify({target:'chrome-debug',...receipt,statePreserved:before===after,sourceChangeObserved:true},null,2));
}finally{await writeFile(path.join(output,'provider.log'),logs.join('\n'));await session.stop()}
