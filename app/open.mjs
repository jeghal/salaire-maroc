import { execFile } from 'node:child_process';

const port = Number(process.env.PORT ?? 8096);
const url = 'http://127.0.0.1:' + port + '/';
const lan = process.argv.includes('--lan');
let running = false;

try {
  const response = await fetch(url + 'health', {signal:AbortSignal.timeout(700)});
  running = response.ok && (await response.json()).application === 'salaire-maroc-web';
} catch {
  // A local server will be started below.
}

if (process.argv.includes('--check')) {
  console.log(running ? 'Ojrati is already available at ' + url : 'Ojrati is ready to start.');
} else if (running && !lan) {
  execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},error=>{
    if (error) {
      console.log('Open this address in your browser: ' + url);
      process.exitCode = 1;
    }
  });
} else {
  if (running && lan) process.env.PORT = String(port + 1);
  await import('./server.mjs');
}
