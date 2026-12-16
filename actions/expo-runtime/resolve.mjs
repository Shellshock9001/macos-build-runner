// Run only inside the authorized project's execution environment: Expo config
// and plugins are executable project code. Never run them in a shared API process.
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export function compareRuntime(resolution,builtRuntime){
  const runtime=resolution?.runtimeVersion;
  if(typeof runtime!=='string'||!runtime||/[\r\n]/.test(runtime))throw Error('Expo did not resolve a runtime version');
  const fingerprint=Array.isArray(resolution.fingerprintSources)&&resolution.fingerprintSources.length>0;
  return {runtimeVersion:runtime,workflow:resolution.workflow??null,fingerprint,comparison:!builtRuntime||!fingerprint?'not-established':runtime===builtRuntime?'match':'mismatch'};
}

export function resolveRuntime(project,platform,builtRuntime=''){
  if(!['ios','android'].includes(platform))throw Error('Select the target platform');
  const cwd=path.resolve(project);
  const require=createRequire(path.join(cwd,'package.json'));
  const manifest=require.resolve('expo-updates/package.json');
  const pkg=JSON.parse(readFileSync(manifest,'utf8'));
  const bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin?.['expo-updates'];
  if(!bin)throw Error('Installed expo-updates has no runtime resolver CLI');
  const result=JSON.parse(execFileSync(process.execPath,[path.resolve(path.dirname(manifest),bin),'runtimeversion:resolve','--platform',platform],{cwd,encoding:'utf8',maxBuffer:64*1024*1024,stdio:['ignore','pipe','inherit']}));
  return {platform,provider:'expo-updates',providerVersion:pkg.version,...compareRuntime(result,builtRuntime)};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const result=resolveRuntime(process.argv[2]||'.',process.argv[3],process.argv[4]||'');
    console.log(JSON.stringify(result));
    // Don't publish source contents, environment variables, or Expo config.
    if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`runtime_version=${result.runtimeVersion}\ncomparison=${result.comparison}\n`);
  }catch(error){console.error('Expo runtime resolution failed:',error.message);process.exitCode=1;}
}
