const { chromium }=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{const b=await chromium.launch({headless:true, ...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
try{
 const p=await b.newPage({viewport:{width:640,height:360}});const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(process.env.GAME_URL||'http://127.0.0.1:8080',{waitUntil:'networkidle'});
 await p.locator('canvas').first().waitFor({timeout:5000});
 await p.keyboard.down('ArrowRight');await p.waitForTimeout(250);await p.keyboard.up('ArrowRight');
 if(errors.length)throw Error(errors.join('\n'));
 console.log('Canvas exists, input dispatched, no uncaught JS errors (not a gameplay acceptance test)');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
