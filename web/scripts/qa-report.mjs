// Keep development evidence separate from the archived release directories.
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'

export async function buildIdentity(outDir='dist') {
  const workingTreeChanges=!!execFileSync('git',['status','--porcelain','--','.'],{encoding:'utf8'}).trim()
  const entrySHA256=createHash('sha256').update(await readFile(resolve(outDir,'index.html'))).digest('hex')
  return {workingTreeChanges,entrySHA256}
}

export async function saveReport(id,report,defaultDirectory='../docs/qa/v3.0') {
  const directory=resolve(process.env.QA_DIR??defaultDirectory)
  await mkdir(directory,{recursive:true})
  const result={...report,...await buildIdentity()}
  await writeFile(resolve(directory,id+'-'+result.revision+'.json'),JSON.stringify(result,null,2)+'\n')
}
