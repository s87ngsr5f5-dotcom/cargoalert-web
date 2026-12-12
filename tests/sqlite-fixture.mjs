import {DatabaseSync} from 'node:sqlite';
export function database(){
 const raw=new DatabaseSync(':memory:');
 return {
  close:()=>raw.close(),exec:sql=>raw.exec(sql),
  prepare(sql){
   const stmt=raw.prepare(sql);let args=[];
   return {
    bind(...a){args=a;return this;},
    run(){const meta=stmt.run(...args);return {...meta,meta,success:true}},
    first(){return stmt.get(...args)??null},
    all(){return {results:stmt.all(...args)}}
   };
  },
  async batch(items){
   raw.exec('BEGIN');
   try{const result=items.map(s=>s.run());raw.exec('COMMIT');return result;}
   catch(e){raw.exec('ROLLBACK');throw e;}
  }
 };
}
