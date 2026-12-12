// A single timer may wake both channels; each deadline is independent.
export function dualHold(){
  let since=[null,null],lastLimit;
  function reset(){since=[null,null];lastLimit=undefined;}
  function sample(values,limit,hold,now=performance.now()){
    if(limit!==lastLimit)reset();
    lastLimit=limit;
    const remaining=values.map((v,i)=>{
      if(!Number.isFinite(v)||Math.abs(v)<limit){since[i]=null;return 0;}
      since[i]??=now;
      return Math.max(0,Math.ceil(since[i]+hold-now));
    });
    return {waiting:remaining.map(v=>v>0),next:Math.min(...remaining.filter(Boolean),Infinity)};
  }
  return {sample,reset};
}
