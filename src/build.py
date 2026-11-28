import base64,sys
t=open('src/ui.html',encoding='utf-8').read()
core=open('src/core.js',encoding='utf-8').read()
assert '</script' not in core
b=lambda p: base64.b64encode(open(p,'rb').read()).decode()
t=t.replace('__PDFJS_B64__',b('node_modules/pdfjs-dist/build/pdf.min.mjs')).replace('__WORKER_B64__',b('node_modules/pdfjs-dist/build/pdf.worker.min.mjs')).replace('__CORE__',core)
open(sys.argv[1],'w',encoding='utf-8').write(t)
