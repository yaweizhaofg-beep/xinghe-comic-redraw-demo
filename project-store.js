'use strict';
const projectStore = (() => {
  let connection;
  function open() {
    connection ??= new Promise((resolve,reject)=>{
      const request=indexedDB.open('novatale-comic-redraw',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('projects');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(new Error('其他标签页正占用工程存储。'));
    });
    return connection;
  }
  async function load(){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const request=db.transaction('projects').objectStore('projects').get('current');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  async function save(snapshot){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const transaction=db.transaction('projects','readwrite');
      transaction.oncomplete=resolve;
      transaction.onabort=()=>reject(transaction.error);
      transaction.objectStore('projects').put(snapshot,'current');
    });
  }
  return {load,save};
})();
