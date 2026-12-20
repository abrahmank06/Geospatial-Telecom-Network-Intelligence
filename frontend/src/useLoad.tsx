import {useEffect,useState} from 'react'

export function useLoad<T>(load: () => Promise<T>) {
  const [result,setResult] = useState<T>()
  const [failed,setFailed] = useState(false)
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    let active=true
    setFailed(false)
    setResult(undefined)
    load().then(value=>{if(active) setResult(value)}).catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[load,attempt])
  return {result, pending:failed ? <p className="status" role="alert">Data unavailable.
    <button onClick={()=>{setFailed(false);retry(attempt+1)}}>Try again</button></p> : <p role="status" className="status">Loading…</p>}
}
