@echo off
chcp 65001 >nul
cd /d "%~dp0\.."
node -e "const fs=require('fs'),p='uploads/.runtime.json';try{const r=JSON.parse(fs.readFileSync(p,'utf8'));process.kill(r.pid);try{fs.unlinkSync(p)}catch(_){}console.log('\n  [OK] \u5df2\u505c\u6b62\u5c40\u57df\u7f51\u5feb\u4f20\u540e\u53f0\u670d\u52a1 (PID: '+r.pid+')\n')}catch(e){try{fs.unlinkSync(p)}catch(_){}console.log('\n  [--] \u5f53\u524d\u6ca1\u6709\u6b63\u5728\u8fd0\u884c\u7684\u540e\u53f0\u670d\u52a1\u3002\n')}"
pause
