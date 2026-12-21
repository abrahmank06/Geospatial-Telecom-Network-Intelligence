import {chromium,firefox,webkit} from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'

const engines={chrome:chromium,msedge:chromium,firefox,webkit}
const server=await preview({base:'/pakconnect/',preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
const routes=['/overview','/network-explorer','/hotspots','/anomalies','/investigations','/methodology']
const failures=[]
async function audit(name){
  const engine=engines[name]
  const options=engine===chromium?{channel:name}:{executablePath:process.env[name.toUpperCase()+'_PATH']}
  const browser=await engine.launch({...options,timeout:30000})
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800}})
    page.setDefaultTimeout(20000)
    page.on('pageerror',e=>failures.push(name+' '+e.message))
    page.on('response',r=>{if(r.status()>=400)failures.push(name+' '+r.status()+' '+r.url())})
    console.log(name,browser.version())
    await page.goto(base)
    await page.locator('.opening-stats').waitFor()
    await page.getByRole('link',{name:'View presentation'}).click()
    await page.locator('.deck article').waitFor()
    await page.keyboard.press('End')
    await page.locator('.deck-number').first().waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.opening-stats').waitFor()
    for(const path of routes){
      const context=name+' '+path
      await page.goto(base+'#'+path)
      const ready=page.locator(path==='/methodology'?'.method-map':'.map-canvas[data-full-extent=true], .map-message[role=alert]').first()
      await ready.waitFor()
      await page.reload()
      await ready.waitFor()
      const title=await page.locator('h1').innerText()
      assert.equal(await page.title(),title+' · PakConnect')
      if(path!=='/methodology')assert.equal(await page.locator('.sidebar a[aria-current=page]').getAttribute('aria-label'),title)
      const errors=await page.getByRole('alert').allTextContents()
      if(errors.length)failures.push(context+' '+errors)
      for(const [width,height] of [[1440,900],[1191,680],[1024,320],[901,420],[768,1024],[681,800],[568,320],[390,844],[320,640]]){
        await page.setViewportSize({width,height})
        const issues=await page.evaluate(async()=>{
          await document.fonts.ready
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          const problems=[]
          if(document.documentElement.scrollWidth>innerWidth+1)problems.push('page overflow '+document.documentElement.scrollWidth)
          for(const el of document.querySelectorAll('.stat,.topbar,.panel,.sidebar,.page-heading,.stats,.method-map')){
            if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)problems.push(el.className+' overflow '+(el.scrollWidth-el.clientWidth))
          }
          const last=document.querySelector('.sidebar nav a:last-child')
          if(last.getBoundingClientRect().bottom>innerHeight && getComputedStyle(last.closest('aside')).overflowY==='visible')problems.push('last link below viewport')
          const values=[...document.querySelectorAll('.stats dd,.stats .stat strong')].map(el=>el.getBoundingClientRect())
          if(innerWidth>680&&values.some((r,i)=>i%2===1&&Math.abs(r.bottom-values[i-1].bottom)>1))problems.push('misaligned summary values')
          for(const el of document.querySelectorAll('.comparison,.district-grid,.reach-list,.upset')){
            if(el.scrollWidth>el.clientWidth&&(!el.hasAttribute('aria-label')||el.tabIndex!==0))problems.push('unnamed or unfocusable scroll area')
          }
          for(const el of document.querySelectorAll('button,input,select')){
            if(!el.getClientRects().length||el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')||el.innerText?.trim()||el.labels?.length||el.title)continue
            problems.push('unnamed '+el.outerHTML.slice(0,80))
          }
          return [...new Set(problems)]
        })
        if(issues.length)failures.push(context+' '+width+' '+issues.join(', '))
        if(height===320&&width===1024){
          const last=page.locator('.sidebar nav a:last-child')
          await last.focus()
          const box=await last.boundingBox()
          if(!box||box.y+box.height>height+1)failures.push(context+' last navigation link unreachable')
        }
      }
      if(path==='/investigations'){
        const results=page.getByRole('region',{name:'Matching investment results'})
        await results.focus()
        await page.keyboard.press('ArrowRight')
        await page.waitForFunction(()=>document.activeElement.scrollLeft>0)
      }
      const menu=page.getByLabel('Open navigation')
      await menu.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('dialog').waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({state:'hidden'})
      if(!await menu.evaluate(el=>document.activeElement===el))failures.push(context+' drawer focus')
      await menu.click()
      const next=routes.slice(0,-1)[routes.indexOf(path)+1]??'/overview'
      await page.locator('dialog a[href="#'+next+'"]').click()
      await page.waitForURL(base+'#'+next)
      await page.waitForFunction(()=>document.activeElement===document.querySelector('main'))
      await page.locator('.map-canvas[data-full-extent=true]').first().waitFor()
      console.log(context,'checked')
    }
  }finally{await browser.close()}
}
try{
  for(const name of process.argv.length>2?process.argv.slice(2):['chrome']){
    try{await audit(name)}catch(e){failures.push(name+' '+e.message.slice(0,480))}
  }
}finally{await server.close()}
if(failures.length){console.error(failures.join('\n'));process.exitCode=1}
