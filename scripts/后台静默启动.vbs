Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
appDir = fso.GetParentFolderName(scriptDir)
shell.CurrentDirectory = appDir
shell.Run "node -e ""const fs=require('fs'),cp=require('child_process'),p='uploads/.runtime.json';try{const r=JSON.parse(fs.readFileSync(p));process.kill(r.pid,0);cp.execFile('cmd.exe',['/c','start','','http://127.0.0.1:'+r.port]);process.exit(0)}catch(e){}const c=cp.spawn(process.execPath,['src/index.js','--open'],{detached:true,stdio:'ignore'});c.unref();""", 0, False
