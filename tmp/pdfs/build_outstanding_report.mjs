import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.resolve('package.json'));
const { jsPDF } = require('jspdf');
const { autoTable } = require('jspdf-autotable');
const rows = JSON.parse(fs.readFileSync('tmp/pdfs/outstanding-current.json', 'utf8'));
const money = value => `Rs. ${Number(value).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
const sum = key => rows.reduce((total, row) => total + Math.round(Number(row[key] || 0) * 100), 0) / 100;
for (const row of rows) {
  if (Math.round(Number(row['Pending Fee'])*100)-Math.round(Number(row['Pending Fee Paid'])*100)!==Math.round(Number(row['Outstanding Balance'])*100)) throw Error(`Balance mismatch: ${row['Student Code']}`);
}
if (new Set(rows.map(row=>row['Student ID'])).size !== rows.length) throw Error('Duplicate student IDs');
const doc = new jsPDF({ orientation:'landscape', unit:'mm', format:'a4' });
doc.addFileToVFS('Amiri-Regular.ttf', fs.readFileSync('src/modules/cashbook/Amiri-Regular.ttf').toString('base64'));
doc.addFont('Amiri-Regular.ttf','Amiri','normal');
doc.internal.events.subscribe('preProcessText', payload => Object.assign(payload.options,{isInputVisual:false,isOutputVisual:true,isOutputRtl:false}));
doc.setProperties({title:'Outstanding Pending Fees - 04 November 2026',author:'Madrasa Darul Quran Education System',subject:'Student opening/pending balance report from supplied CSV'});
const width=doc.internal.pageSize.getWidth(), height=doc.internal.pageSize.getHeight();
const margin=12;
function text(value,x,y,size=10,color='#193e34',bold=false){
  doc.setFont('helvetica',bold?'bold':'normal'); doc.setFontSize(size); doc.setTextColor(color); doc.text(value,x,y);
}
function heading(title,subtitle){
  text('MADRASA DARUL QURAN EDUCATION SYSTEM',margin,16,11,'#426257',true);
  text(title,margin,27,20,'#173f33',true);
  text(subtitle,margin,35,9,'#52665e');
  doc.setDrawColor('#c8d6d0'); doc.line(margin,40,width-margin,40);
}
const defaultOptions={
  margin:{left:margin,right:margin,top:17,bottom:16},theme:'grid',
  styles:{font:'helvetica',fontStyle:'normal',fontSize:9,cellPadding:1.6,overflow:'linebreak',valign:'middle',lineColor:[216,226,220],lineWidth:0.15},
  headStyles:{fillColor:[28,66,53],textColor:255,fontStyle:'bold',fontSize:8.5},
  alternateRowStyles:{fillColor:[246,249,247]},
  rowPageBreak:'avoid',showHead:'everyPage',
  didParseCell:({cell,section,column})=>{
    if(/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/.test(cell.text.join(' '))){cell.styles.font='Amiri';cell.styles.fontStyle='normal';cell.styles.fontSize=11;cell.styles.halign='right';}
    if(section==='body' && cell.raw==='Not recorded') cell.styles.textColor=[115,123,119];
  },
};
heading('Outstanding Pending Fees','Snapshot: 04 November 2026 | Currency: PKR | All records in the supplied export');
const summaries=[['Students',String(rows.length)],['Outstanding Balance',money(sum('Outstanding Balance'))]];
const boxWidth=(width-margin*2-3)/2;
for(let i=0;i<summaries.length;i++){
  const x=margin+i*(boxWidth+3);
  doc.setFillColor(i===1?'#e7f0eb':'#f2f6f3'); doc.roundedRect(x,46,boxWidth,22,2,2,'F');
  text(summaries[i][0],x+4,53,8.5,'#52665e'); text(summaries[i][1],x+4,62,15,'#173f33',true);
}
text('Opening/pending balances only. Monthly tuition arrears are excluded.',margin,76,9,'#52665e');
autoTable(doc,{...defaultOptions,startY:81,
  head:[['#','Student Code','Student','Class','Monthly Fee','Opening / Pending','Pending Paid','Outstanding','Balance Status']],
  body:rows.map((r,i)=>[i+1,r['Student Code'],r.Student,r.Class,money(r['Monthly Fee']),money(r['Pending Fee']),money(r['Pending Fee Paid']),money(r['Outstanding Balance']),r['Balance Status']]),
  foot:[['','TOTAL','','','',money(sum('Pending Fee')),money(sum('Pending Fee Paid')),money(sum('Outstanding Balance')),'']],showFoot:'lastPage',
  footStyles:{fillColor:[228,238,232],textColor:[22,61,46],fontStyle:'bold',halign:'right'},
  columnStyles:{0:{cellWidth:11},1:{cellWidth:28},2:{cellWidth:46},3:{cellWidth:32},4:{cellWidth:30,halign:'right'},5:{cellWidth:32,halign:'right'},6:{cellWidth:29,halign:'right'},7:{cellWidth:36,halign:'right',textColor:[158,42,42]},8:{cellWidth:29}},
});
doc.addPage();
heading('Student & Contact Details','Same 32 students as the balance schedule | Blank source fields appear as Not recorded');
autoTable(doc,{...defaultOptions,startY:46,
  head:[['#','Student Code','Student','Guardian','Contact','Status','Joining Date','Leaving Date']],
  body:rows.map((r,i)=>[i+1,r['Student Code'],r.Student,r.Guardian||'Not recorded',r.Contact||'Not recorded',r['Student Status'],r['Joining Date']||'Not recorded',r['Leaving Date']||'Not recorded']),
  columnStyles:{0:{cellWidth:11},1:{cellWidth:28},2:{cellWidth:49},3:{cellWidth:52},4:{cellWidth:40},5:{cellWidth:23},6:{cellWidth:35},7:{cellWidth:35}},
});
doc.addPage();
heading('Record & Payment History','Student identifiers, source timestamps (UTC) and pending-fee payment dates');
autoTable(doc,{...defaultOptions,startY:46,
  styles:{...defaultOptions.styles,cellPadding:1.3},
  head:[['#','Student Code / Student ID','Record Created (UTC)','Imported (UTC)','Payment Count','First Payment','Last Payment']],
  body:rows.map((r,i)=>[i+1,`${r['Student Code']}\n${r['Student ID']}`,r['Record Created At (UTC)']||'Not recorded',r['Imported At (UTC)']||'Not recorded',r['Payment Count'],r['First Payment Date']||'Not recorded',r['Last Payment Date']||'Not recorded']),
  columnStyles:{0:{cellWidth:11},1:{cellWidth:80,fontSize:8},2:{cellWidth:52,fontSize:8},3:{cellWidth:46,fontSize:8},4:{cellWidth:21,halign:'right'},5:{cellWidth:31.5},6:{cellWidth:31.5}},
});
const pages=doc.getNumberOfPages();
for(let page=1;page<=pages;page++){
  doc.setPage(page);doc.setDrawColor('#d7e1dc');doc.line(margin,height-13,width-margin,height-13);
  text('Outstanding Pending Fees | Source: user-supplied CSV | 04 Nov 2026',margin,height-7,8,'#64766d');
  doc.setFont('helvetica','normal');doc.text(`Page ${page} of ${pages}`,width-margin,height-7,{align:'right'});
}
fs.mkdirSync('output/pdf',{recursive:true});
const output='output/pdf/outstanding-pending-fees-2026-11-04.pdf';
fs.writeFileSync(output,Buffer.from(doc.output('arraybuffer')));
console.log(JSON.stringify({output,students:rows.length,pending:sum('Pending Fee'),paid:sum('Pending Fee Paid'),outstanding:sum('Outstanding Balance'),pages}));
