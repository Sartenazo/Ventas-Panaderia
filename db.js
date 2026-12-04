// Almacenamiento en el móvil (IndexedDB). Funciona sin conexión.
(function (g) {
  const NOMBRE = 'ventas-panaderia', VERSION = 1;
  let abierta = null;
  function abrir() {
    if (abierta) return abierta;
    abierta = new Promise((ok, mal) => {
      const r = indexedDB.open(NOMBRE, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('ventas')) db.createObjectStore('ventas', { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { abierta = null; mal(r.error); };
    });
    return abierta;
  }
  async function tx(almacen, fn) {
    const db = await abrir();
    return new Promise((ok, mal) => {
      const t = db.transaction(almacen, 'readwrite');
      fn(t.objectStore(almacen));
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
      t.onabort = () => mal(t.error);
    });
  }
  const req = r => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  g.BD = {
    async leer(k) { const db = await abrir(); return req(db.transaction('kv').objectStore('kv').get(k)); },
    guardar(k, v) { return tx('kv', s => s.put(v, k)); },
    borrar(k) { return tx('kv', s => s.delete(k)); },
    async ventas() {
      const db = await abrir();
      const l = await req(db.transaction('ventas').objectStore('ventas').getAll());
      return l.sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado));
    },
    async venta(id) { const db = await abrir(); return req(db.transaction('ventas').objectStore('ventas').get(id)); },
    guardarVenta(v) { return tx('ventas', s => s.put(v)); },
    borrarVenta(id) { return tx('ventas', s => s.delete(id)); },
    async vaciarTodo() { await tx('ventas', s => s.clear()); await tx('kv', s => s.clear()); }
  };
})(self);
