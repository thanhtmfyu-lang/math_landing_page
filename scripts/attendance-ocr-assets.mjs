import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {attendanceOcrPath} from '../src/native/lesson-upload/attendance-ocr-path.mjs';

const resolve=createRequire(import.meta.url).resolve;
const files={
 'worker.min.js':'tesseract.js/dist/worker.min.js',
 'core.wasm.js':'tesseract.js-core/tesseract-core-lstm.wasm.js',
 'vie.traineddata.gz':'@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz',
 'eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
 'LICENSE-tesseract.txt':'tesseract.js/LICENSE.md',
 'LICENSE-tesseract-core.txt':'tesseract.js-core/LICENSE',
};

export function attendanceOcrAssets(){
 return {
  name:'mtm-attendance-ocr-assets',
  configureServer(server){
   server.middlewares.use(attendanceOcrPath,(request,response,next)=>{
    const file=request.url?.split('?')[0].slice(1);
    if(request.method!=='GET'||!file||!Object.hasOwn(files,file))return next();
    const type=file.endsWith('.js')?'text/javascript':file.endsWith('.gz')?'application/gzip':'text/plain';
    response.setHeader('Content-Type',type);
    response.end(readFileSync(resolve(files[file])));
   });
  },
  generateBundle(){
   for(const [file,source] of Object.entries(files))this.emitFile({type:'asset',fileName:`${attendanceOcrPath.slice(1)}/${file}`,source:readFileSync(resolve(source))});
  },
 };
}
