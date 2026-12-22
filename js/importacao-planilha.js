// importar a planilha de programacao diaria (Excel compartilhado, uma aba por dia) - so admin, p/ testes
"use strict";

// colunas da planilha -> campos do app (nomes ja normalizados com norm())
// INÍCIO / TÉRMINO / OBS. aparecem 2x: a 1a e da operacao (ou planejamento, no OBS.), a 2a do faturamento (ou operacao)
const PLAN_COLS = {
  agenda:["agenda"], carga:["carga"], cubagem:["cubagem"], pedidos:["pedidos"], peso:["peso"], nome:["comentarios","comentario"],
  uf:["uf"], cubagemVeiculo:["m3 veiculo"], transportadora:["transportadora"], cifFob:["cif fob"], doca:["doca"], valor:["r carga"],
  chegada:["chegada"], placa:["placa"], status:["status"], paletes:["paletes"], equipe:["equipe"], espaco:["espaco"], espacoM3:["m3"],
  responsavelFat:["responsavel"], romaneio:["romaneio"],
  nota:["nota","notas","nf"], cliente:["cliente"],
};
const PLAN_DUPL = { inicio:["inicioCarreg","inicioFat"], termino:["fimCarreg","fimFat"], obs:["obs1","obs2"] };
const MESES = ["janeiro","fevereiro","marco","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const PL = {};

$("#btnImportPlan").onclick = ()=>{
  if (S.perfil?.setor !== "admin") return;
  abrirModal(`${cabecalho("table","Importar planilha de programação (teste)")}
  <div class="bd" id="plBd">
    <label class="drop" id="plDrop"><input type="file" id="plFile" accept=".xlsx,.xlsm,.xls" hidden>
      ${icone("cloud-upload")}<div><b>Arraste aqui a planilha de programação diária</b><br>(o Excel com uma aba por dia: 01, 02, 03…) ou clique para escolher</div></label>
    <p style="font-size:12px;color:var(--texto-3);margin:12px 0 0">Serve para testar o sistema com dados reais. Cada aba de dia vira cargas (programadas, em atraso, extras, frigoríficos) e coletas paletizadas, já com o que cada setor preencheu na planilha.</p>
  </div>
  <div class="ft"><span id="plInfo" style="margin-right:auto;color:var(--texto-3)"></span><button class="btn" data-close>Cancelar</button><button class="btn primary" id="plGo" disabled>${icone("download")}Importar</button></div>`);
  const drop = $("#plDrop");
  $("#plFile").onchange = e=>e.target.files[0] && lerPlanilha(e.target.files[0]);
  drop.addEventListener("dragover", e=>{ e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", ()=>drop.classList.remove("over"));
  drop.addEventListener("drop", e=>{ e.preventDefault(); drop.classList.remove("over"); e.dataTransfer.files[0] && lerPlanilha(e.dataTransfer.files[0]); });
  $("#plGo").onclick = confirmarPlanilha;
};

// leitura
async function lerPlanilha(file){
  try{
    const wb = XLSX.read(await file.arrayBuffer(), {type:"array"});
    const info = wb.Workbook?.Sheets || [];
    const dias = [];
    wb.SheetNames.forEach((nome, i)=>{
      if (info[i]?.Hidden) return;                               // abas ocultas (antigas) ficam de fora
      const m = nome.trim().match(/^(\d{1,2})\s*\.?$/);           // "01", "2", "16."
      if (!m || +m[1] < 1 || +m[1] > 31) return;
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[nome], {header:1, raw:true, defval:""});
      const lido = lerAbaDia(aoa);
      if (!lido.cargas.length && !lido.pals.length) return;
      dias.push({aba:nome, dia:+m[1], ...lido});
    });
    if (!dias.length) return toast("Não achei abas de dia (01, 02, 03…) com cargas nesse arquivo.", true);
    // mes/ano: o mais comum nas datas dos comentarios; senao o nome do arquivo; senao a data do topo
    const cont = {};
    dias.forEach(d=>d.cargas.forEach(c=>{ const iso = dataDoNome(c.nome); if (iso) cont[iso.slice(0,7)] = (cont[iso.slice(0,7)]||0)+1; }));
    let ym = Object.entries(cont).sort((a,b)=>b[1]-a[1])[0]?.[0];
    if (!ym){
      const n = norm(file.name), mes = MESES.findIndex(x=>n.includes(x)), ano = n.match(/\b(20\d\d)\b/)?.[1];
      ym = mes>=0 ? `${ano||S.data.slice(0,4)}-${pad(mes+1)}` : S.data.slice(0,7);
    }
    dias.forEach(d=>{ d.data = `${ym}-${pad(d.dia)}`; });
    dias.sort((a,b)=>a.dia-b.dia);
    PL.file = file.name; PL.dias = dias;
    // ja marca o dia escolhido no topo (ou o ultimo dia da planilha)
    const doTopo = dias.find(d=>d.data===S.data);
    PL.sel = new Set([(doTopo || dias.at(-1)).aba]);
    montarPreviewPlan();
  }catch(err){ toast("Não consegui ler a planilha: "+err.message, true); }
}

// texto da celula
const txt = v => String(v ?? "").replace(/\s+/g," ").trim();
const vazio = v => { const s = txt(v); return !s || s==="*" || s==="-" || s.startsWith("#"); };
// hora: numero do Excel (fracao do dia) ou texto "08:30" / "8h30"
function horaPlan(v){
  if (typeof v === "number"){
    if (v < 0) return "";
    let m = Math.round((v - Math.floor(v)) * 1440); if (m >= 1440) m = 0;
    return `${pad(Math.floor(m/60))}:${pad(m%60)}`;
  }
  const m = txt(v).match(/^(\d{1,2})\s*[:hH]\s*(\d{2})/);
  return m && +m[1] < 24 ? `${pad(m[1])}:${m[2]}` : "";
}
const dataExcel = v => { if (typeof v !== "number" || v < 30000) return ""; const d = new Date(Math.round((v-25569)*864e5)); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`; };
function statusPlan(v){
  const s = norm(v);
  if (!s) return "";
  if (s.includes("finaliz")) return "finalizado";
  if (s.includes("aguard")) return "aguardando_veiculo";
  if (s.includes("carregando")) return "carregando";
  if (s.includes("doca")) return "na_doca";
  return "";
}
function snPlan(v){ const s = norm(v); return s==="sim"||s==="s" ? "sim" : s==="nao"||s==="n" ? "nao" : ""; }

// titulo da coluna normalizado ("M³ veículo" -> "m3 veiculo")
const normCab = h => norm(String(h ?? "").replace(/³/g,"3").replace(/²/g,"2"));
// mapeia uma linha de cabecalho: campo -> indice da coluna
function mapaCabecalho(row){
  const map = {}, vistos = {};
  row.forEach((h,i)=>{
    const n = normCab(h); if (!n) return;
    if (PLAN_DUPL[n]){ const k = PLAN_DUPL[n][vistos[n]=(vistos[n]||0)]; vistos[n]++; if (k && map[k]==null) map[k] = i; return; }
    for (const [k,syn] of Object.entries(PLAN_COLS)) if (syn.includes(n) && map[k]==null){ map[k] = i; break; }
  });
  return map;
}
// tipo do bloco de cargas pelo titulo logo acima do cabecalho (1a linha nao vazia acima)
function tipoBloco(aoa, i){
  for (let j = i-1; j >= Math.max(0, i-2); j--){
    const t = norm(aoa[j].join(" "));
    if (!t) continue;
    if (t.includes("atraso")) return "atraso";
    if (t.includes("extra")) return "extra";
    if (t.includes("frigorif")) return "frigorifico";
    break;
  }
  return "programada";
}
function lerAbaDia(aoa){
  // acha os cabecalhos: cargas (CARGA + COMENTÁRIOS) e paletizadas (NOTA + CLIENTE)
  const cabs = [];
  aoa.forEach((r,i)=>{
    const ns = r.map(normCab);
    if (ns.includes("carga") && ns.some(n=>n.startsWith("comentario"))) cabs.push({i, tipo:tipoBloco(aoa,i), map:mapaCabecalho(r)});
    else if (ns.includes("nota") && ns.includes("cliente")) cabs.push({i, tipo:"pal", map:mapaCabecalho(r)});
  });
  const cargas = [], pals = [];
  cabs.forEach((cb, n)=>{
    const fim = cabs[n+1]?.i ?? aoa.length;
    const g = (r,k) => cb.map[k]!=null ? r[cb.map[k]] : "";
    for (let i = cb.i+1; i < fim; i++){
      const r = aoa[i];
      if (cb.tipo === "pal"){
        const nota = txt(g(r,"nota")).replace(/\.0+$/,"");
        if (!/\d/.test(nota) || nota.length > 20) continue;
        const transp = txt(g(r,"transportadora")), placa = txt(g(r,"placa")).toUpperCase();
        const ult = pals.at(-1);
        // linha sem transportadora (e mesma placa ou sem placa) = mais uma nota da coleta de cima
        if (ult && !transp && (!placa || !ult.placa || placa===ult.placa)){
          ult.notas.push({nota, cliente:txt(g(r,"cliente")).toUpperCase()});
          for (const [k,v] of Object.entries(palCampos(r,g))) if (v!=="" && !ult[k]) ult[k] = v;
          continue;
        }
        pals.push({notas:[{nota, cliente:txt(g(r,"cliente")).toUpperCase()}], transportadora:transp, ...palCampos(r,g)});
      } else {
        const carga = txt(g(r,"carga")).replace(/\.0+$/,"").replace(/\s/g,"");
        if (!/\d/.test(carga) || carga.length > 20) continue;
        cargas.push(cargaDaLinha(r, g, carga, cb.tipo));
      }
    }
  });
  return {cargas, pals};
}
function palCampos(r, g){
  const p = {
    obs: vazio(g(r,"obs1")) ? "" : txt(g(r,"obs1")),
    chegada: horaPlan(g(r,"chegada")), placa: txt(g(r,"placa")).toUpperCase(),
    inicio: horaPlan(g(r,"inicioCarreg")), termino: horaPlan(g(r,"fimCarreg")),
    paletes: vazio(g(r,"paletes")) ? "" : txt(g(r,"paletes")),
    equipe: vazio(g(r,"equipe")) ? "" : txt(g(r,"equipe")).toUpperCase(),
    obsOp: vazio(g(r,"obs2")) ? "" : txt(g(r,"obs2")),
  };
  return p;
}
function cargaDaLinha(r, g, carga, bloco){
  const nome = txt(g(r,"nome"));
  let cif = txt(g(r,"cifFob")).toUpperCase();
  if (!["CIF","FOB"].includes(cif)) cif = /\bFOB\b/i.test(nome) ? "FOB" : "CIF";
  const c = {carga, nome, bloco, cifFob:cif,
    categoria: bloco==="extra"||bloco==="frigorifico" ? bloco : "programada",
    doca: txt(g(r,"doca")).toUpperCase(), uf: txt(g(r,"uf")).toUpperCase(),
    pedidos: Math.round(num(g(r,"pedidos"))), cubagem: num(g(r,"cubagem")), peso: num(g(r,"peso")), valor: num(g(r,"valor")),
    transportadora: vazio(g(r,"transportadora")) ? "" : txt(g(r,"transportadora")),
    cubagemVeiculo: num(g(r,"cubagemVeiculo")) || "",
    chegada: horaPlan(g(r,"chegada")), placa: txt(g(r,"placa")).toUpperCase(),
    status: statusPlan(g(r,"status")),
    inicioCarreg: horaPlan(g(r,"inicioCarreg")), fimCarreg: horaPlan(g(r,"fimCarreg")),
    equipe: vazio(g(r,"equipe")) ? "" : txt(g(r,"equipe")).toUpperCase(),
    sobrouEspaco: snPlan(g(r,"espaco")), espacoM3: vazio(g(r,"espacoM3")) ? "" : txt(g(r,"espacoM3")),
    inicioFat: horaPlan(g(r,"inicioFat")), fimFat: horaPlan(g(r,"fimFat")),
    responsavelFat: vazio(g(r,"responsavelFat")) ? "" : txt(g(r,"responsavelFat")),
    romaneio: vazio(g(r,"romaneio")) ? "" : txt(g(r,"romaneio")).replace(/\.0+$/,""),
  };
  const obsPlan = [], obsOp = [];
  if (dataExcel(g(r,"agenda"))) obsPlan.push("Agenda: "+dataExcel(g(r,"agenda")));
  if (!vazio(g(r,"obs1"))) obsPlan.push(txt(g(r,"obs1")));
  if (!vazio(g(r,"obs2"))) obsOp.push(txt(g(r,"obs2")));
  // paletes: numero vai para "Qtd. paletes"; texto (ex.: 40m³) vai para a observacao
  const pal = g(r,"paletes");
  if (!vazio(pal)){
    const n = num(pal);
    if (/^\s*\d+([.,]\d+)?\s*$/.test(String(pal))){ c.qtdPaletes = Math.round(n); if (n > 0) c.paletizado = "sim"; }
    else obsOp.push("Paletes: "+txt(pal));
  }
  c.obsPlanejamento = obsPlan.join(" · ");
  c.obsOperacao = obsOp.join(" · ");
  return c;
}

// junta os dias marcados: cargas por id (dias seguintes completam/atualizam), coletas por dia + 1a nota
function itensPlan(){
  const cargas = new Map(), pals = new Map();
  for (const d of PL.dias){
    if (!PL.sel.has(d.aba)) continue;
    for (const c of d.cargas){
      const id = "c_"+c.carga.replace(/[^\w-]/g,"_");
      const novo = {...c, id, aba:d.aba, data: dataDoNome(c.nome) || d.data};
      const ant = cargas.get(id);
      if (!ant){ cargas.set(id, novo); continue; }
      // ja apareceu num dia anterior: mantem o tipo e a data de la; o resto, o que tiver valor, atualiza
      for (const [k,v] of Object.entries(novo)) if (v!=="" && v!=null && v!==0 && !["categoria","data","bloco"].includes(k)) ant[k] = v;
    }
    for (const p of d.pals){
      const id = `pl_${d.data}_${p.notas[0].nota}`.replace(/[^\w-]/g,"_");
      pals.set(id, {...p, id, aba:d.aba, data:d.data});
    }
  }
  return {cargas:[...cargas.values()], pals:[...pals.values()]};
}

// previa
function montarPreviewPlan(){
  const {cargas, pals} = itensPlan();
  PL.itens = {cargas, pals};
  const conta = d => {
    const n = k => d.cargas.filter(c=>c.bloco===k).length;
    return [[n("programada"),"prog."],[n("atraso"),"atraso"],[n("extra"),"extras"],[n("frigorifico"),"frigo"],[d.pals.length,"palet."]]
      .filter(x=>x[0]).map(x=>`${x[0]} ${x[1]}`).join(" · ");
  };
  const BLOCO = {programada:"Programada", atraso:"Em atraso", extra:"Extra", frigorifico:"Frigorífico"};
  const linhas = [
    ...cargas.map(c=>{ const e = calcEtapa(c); return `<tr><td>${esc(c.aba)}</td><td>${brData(c.data)}</td><td>${BLOCO[c.bloco]}</td>
      <td><b>${esc(c.carga)}</b></td><td><div class="nome" style="max-width:260px" title="${esc(c.nome)}">${esc(c.nome)}</div></td><td>${esc(c.doca)}</td>
      <td>${esc(c.chegada)}</td><td>${esc(c.placa)}</td><td>${c.status?esc(STATUS_LBL[c.status]):""}</td><td>${esc(c.fimFat)}</td><td>${esc(c.romaneio)}</td>
      <td><span class="et et-${e}">${ETAPA_LBL[e]}</span></td></tr>`; }),
    ...pals.map(p=>{ const e = calcEtapaPal(p); return `<tr><td>${esc(p.aba)}</td><td>${brData(p.data)}</td><td>Paletizada</td>
      <td><b>${esc(p.notas.map(n=>n.nota).join(", "))}</b></td><td><div class="nome" style="max-width:260px">${esc(p.transportadora)} · ${esc(p.notas.map(n=>n.cliente).filter(Boolean).join(", "))}</div></td><td></td>
      <td>${esc(p.chegada)}</td><td>${esc(p.placa)}</td><td></td><td></td><td></td>
      <td><span class="et et-${e}">${etapaLbl("pal",e)}</span></td></tr>`; }),
  ].join("");
  $("#plBd").innerHTML = `
    <div style="margin-bottom:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">${icone("file-spreadsheet",'style="color:var(--s-plan)"')}<b>${esc(PL.file)}</b> · ${PL.dias.length} dias encontrados
      <button class="link" id="plOutro">trocar arquivo</button></div>
    <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="plAll" ${PL.sel.size===PL.dias.length?"checked":""}> <b>Dias para importar</b> <span style="color:var(--texto-3);font-weight:400">(confira a data de cada aba)</span></label>
    <div class="mapgrid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${PL.dias.map(d=>`
      <label class="chk" style="display:flex;align-items:center;gap:8px;border:1px solid var(--borda);border-radius:10px;padding:6px 8px;margin:0">
        <input type="checkbox" data-dia="${esc(d.aba)}" ${PL.sel.has(d.aba)?"checked":""}>
        <span style="flex:1;min-width:0"><b>Aba ${esc(d.aba)}</b><br><small style="color:var(--texto-3)">${conta(d)}</small></span>
        <input type="date" data-dt="${esc(d.aba)}" value="${d.data}" style="width:auto;padding:3px 6px"></label>`).join("")}</div>
    ${linhas ? `<div class="prev"><table><thead><tr><th>Aba</th><th>Data</th><th>Bloco</th><th>Carga / Notas</th><th>Nome / Transportadora</th><th>Doca</th><th>Chegada</th><th>Placa</th><th>Status</th><th>Fim fat.</th><th>Romaneio</th><th>Etapa</th></tr></thead>
      <tbody>${linhas}</tbody></table></div>` : `<p class="warn">Marque pelo menos um dia.</p>`}
    <p style="font-size:12px;color:var(--texto-3);margin:10px 0 0">Cargas em atraso ficam no dia do comentário (ex.: "19/12/26 …" vai para 19/12). Se a carga ou coleta já existir no app, só os campos com valor na planilha são atualizados; célula vazia não apaga nada. Tudo fica marcado como vindo da planilha e pode ser apagado depois com <b>Limpar dia</b>.</p>`;
  $("#plOutro").onclick = ()=>$("#btnImportPlan").click();
  $("#plAll").onchange = e=>{ PL.sel = e.target.checked ? new Set(PL.dias.map(d=>d.aba)) : new Set(); montarPreviewPlan(); };
  document.querySelectorAll("[data-dia]").forEach(c=>c.onchange = e=>{ e.target.checked ? PL.sel.add(c.dataset.dia) : PL.sel.delete(c.dataset.dia); montarPreviewPlan(); });
  document.querySelectorAll("[data-dt]").forEach(c=>c.onchange = e=>{ const d = PL.dias.find(x=>x.aba===c.dataset.dt); if (d && e.target.value){ d.data = e.target.value; montarPreviewPlan(); } });
  $("#plInfo").textContent = `${cargas.length} cargas · ${pals.length} coletas paletizadas`;
  $("#plGo").disabled = !cargas.length && !pals.length;
}

// gravar
const CAMPOS_CARGA_PLAN = ["carga","nome","data","doca","cifFob","uf","pedidos","cubagem","peso","valor","transportadora","obsPlanejamento",
  "cubagemVeiculo","chegada","placa","status","inicioCarreg","fimCarreg","paletizado","qtdPaletes","equipe","sobrouEspaco","espacoM3","obsOperacao",
  "inicioFat","fimFat","responsavelFat","romaneio"];
const CAMPOS_PAL_PLAN = ["data","transportadora","obs","notas","chegada","placa","inicio","termino","paletes","equipe","obsOp"];
const temValor = v => !(v==null || v==="" || (Array.isArray(v) && !v.length));
async function lerExistentes(col, ids){
  const ex = new Map();
  for (let i=0; i<ids.length; i+=100)
    await Promise.all(ids.slice(i,i+100).map(async id=>{ const s = await getDoc(doc(db,col,id)); if (s.exists()) ex.set(id, s.data()); }));
  return ex;
}
async function confirmarPlanilha(){
  const {cargas, pals} = PL.itens;
  const btn = $("#plGo"); btn.disabled = true; btn.textContent = "Importando…";
  let novas=0, atual=0;
  try{
    const exC = await lerExistentes("cargas", cargas.map(c=>c.id));
    const exP = await lerExistentes("paletizadas", pals.map(p=>p.id));
    const ops = [];   // [ref, dados, acao, novo?]
    const montar = (col, it, campos, ex, calc, rotulo) => {
      const dados = {}; for (const k of campos) if (temValor(it[k])) dados[k] = it[k];
      const ref = doc(db, col, it.id);
      if (ex){
        const upd = {}; for (const [k,v] of Object.entries(dados)) if (JSON.stringify(ex[k]??"") !== JSON.stringify(v)) upd[k] = v;
        if (!Object.keys(upd).length) return;
        const etapa = calc({...ex, ...upd});
        ops.push({ref, novo:false, dados:{...upd, etapa, concluida:etapa==="concluida"}, hist:{...histNovo(`atualizou pela planilha (${PL.file} · aba ${it.aba})`), campos:upd}});
      } else {
        const etapa = calc(dados);
        ops.push({ref, novo:true, dados:{...dados, ...rotulo, origem:"planilha", etapa, concluida:etapa==="concluida"}, hist:histNovo(`importou da planilha (${PL.file} · aba ${it.aba})`)});
      }
    };
    cargas.forEach(c=>montar("cargas", c, CAMPOS_CARGA_PLAN, exC.get(c.id), calcEtapa, {categoria:c.categoria, status:c.status||""}));
    pals.forEach(p=>montar("paletizadas", p, CAMPOS_PAL_PLAN, exP.get(p.id), calcEtapaPal, {}));
    // cada item = 2 gravacoes (registro + historico); lote do Firestore aceita ate 500
    for (let i=0; i<ops.length; i+=200){
      const b = writeBatch(db);
      for (const o of ops.slice(i,i+200)){
        const meta = {atualizadoPor:S.perfil.nome, atualizadoPorUid:S.perfil.uid, atualizadoEm:serverTimestamp()};
        if (o.novo){ b.set(o.ref, {...o.dados, ...metaNovo()}); novas++; }
        else { b.update(o.ref, {...o.dados, ...meta}); atual++; }
        b.set(doc(collection(o.ref,"historico")), o.hist);
      }
      await b.commit();
    }
    fecharModal();
    toast(`Planilha importada: ${novas} novos, ${atual} atualizados${ops.length < cargas.length+pals.length ? `, ${cargas.length+pals.length-ops.length} sem mudança` : ""}.`);
    const datas = [...new Set(PL.dias.filter(d=>PL.sel.has(d.aba)).map(d=>d.data))];
    if (datas.length===1 && datas[0]!==S.data) setData(datas[0]);
  }catch(err){
    toast("Erro na importação: "+authMsg(err), true); btn.disabled = false; btn.innerHTML = `${icone("download")}Importar`;
  }
}
