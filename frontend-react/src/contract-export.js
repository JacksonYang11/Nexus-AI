// All layout values are in points. Word uses twentieths of a point for lengths.
const width = 595.3, height = 841.9, margin = 70;
const textWidth = width - margin * 2;
const notice = "脱敏演示 · 未签署";
const twips = pt => Math.round(pt * 20);
const labelText = label => String(label).replace(/[：:]?\s*$/, "：");
const titleOf = pages => pages[0].title + " · " + notice;
const signatureRows = columns => [0, 1, 2].map(i => columns.map(lines => lines[i] || ""));
const signatureHeights = [80, 72, 32];

// Leave room for both seals and handwritten signatures on the final page.
// Estimate conservatively for Word, whose fonts vary between machines.
function bodyStyle(page) {
  const {title, subtitle, sections = [], signatures} = page;
  for (let size = 12.5; size >= 10; size -= .5) {
    const leading = size * 1.8;
    let used = (title ? 40 : 0) + (subtitle ? 28 : 0) + (signatures ? 230 : 0);
    for (const {heading, lines} of sections) {
      if (heading) used += 38;
      for (const text of lines)
        used += 4 + Math.ceil((text.length + 2) / (Math.floor(textWidth / size) - 1)) * leading;
    }
    if (used <= height - margin * 2 - 8 || size === 10) return {size, leading};
  }
}

export async function wordBlob(data, pages) {
  const {Document, Packer, Paragraph, TextRun, Footer, PageNumber, AlignmentType,
    LineRuleType, Table, TableRow, TableCell, TableBorders, BorderStyle, TableLayoutType,
    WidthType, HeightRule, VerticalAlign} = await import("docx");
  const {CENTER, RIGHT, BOTH} = AlignmentType;
  const run = (text, size, bold=false) => new TextRun({
    text, size:Math.round(2 * size), bold, color:"000000",
    font:{ascii:"Times New Roman", hAnsi:"Times New Roman", eastAsia:bold ? "黑体" : "宋体"},
  });
  const para = (text, size, leading, options={}) => new Paragraph({
    children:[run(text, size, options.bold)], alignment:options.align,
    pageBreakBefore:options.newPage, keepNext:options.bold,
    widowControl:false, indent:options.indent ? {firstLine:twips(size * 2)} : undefined,
    spacing:{lineRule:LineRuleType.EXACT, line:twips(leading), before:twips(options.before || 0), after:twips(options.after || 0)},
  });
  const space = (points, newPage=false) => para("", 1, points, {newPage});
  const table = (widths, rows) => new Table({
    alignment:CENTER, layout:TableLayoutType.FIXED, borders:TableBorders.NONE,
    columnWidths:widths.map(twips),
    width:{type:WidthType.DXA, size:twips(widths.reduce((a,b)=>a+b))},
    rows:rows.map(({cells, minHeight}) => new TableRow({
      cantSplit:true, height:{value:twips(minHeight), rule:HeightRule.ATLEAST},
      children:cells.map(({text, align, underline}, i) => new TableCell({
        width:{size:twips(widths[i]), type:WidthType.DXA},
        margins:{top:0,bottom:0,left:0,right:0}, verticalAlign:VerticalAlign.TOP,
        children:[para(text, underline || align === RIGHT ? 14 : 12, 23, {align})],
        borders:underline ? {bottom:{style:BorderStyle.SINGLE, size:5, color:"000000"}} : undefined,
      })),
    })),
  });
  const children = [];
  for (const [i, page] of pages.entries()) {
    const {title, subtitle, fields, sections=[], signatures} = page;
    if (i) children.push(space(1,true));
    if (fields?.length) {
      children.push(space(99), para(title, 32, 51, {bold:true, align:CENTER}));
      if (subtitle) children.push(para(subtitle, 17, 34, {align:CENTER}));
      children.push(space(124));
      for (const [label, value] of fields) {
        children.push(table([167,247], [{minHeight:24, cells:[
          {text:labelText(label),align:RIGHT}, {text:value,align:CENTER,underline:true},
        ]}]), space(37));
      }
      continue;
    }
    const {size,leading} = bodyStyle(page);
    if (title) children.push(para(title,18,31,{bold:true, align:CENTER, after:9}));
    if (subtitle) children.push(para(subtitle,14,28,{align:CENTER}));
    for (const {heading, lines} of sections) {
      if (heading) children.push(para(heading,14,25,{bold:true,before:9,after:4}));
      for (const line of lines) children.push(para(line,size,leading,{align:BOTH, indent:true, after:4}));
    }
    if (signatures) {
      children.push(space(34), table([211,33,211], signatureRows(signatures).map(([left,right],i) => ({
        minHeight:signatureHeights[i], cells:[{text:left},{text:""},{text:right}],
      }))));
    }
  }
  const footer = new Footer({children:[new Paragraph({alignment:CENTER,children:[
    run(notice+"　　　　",9), new TextRun({children:["第 ",PageNumber.CURRENT," 页　共 ",PageNumber.TOTAL_PAGES," 页"],size:18,font:"宋体"}),
  ]})]});
  return Packer.toBlob(new Document({title:titleOf(pages),sections:[{
    properties:{page:{size:{width:twips(width),height:twips(height)},margin:{
      top:twips(margin),bottom:twips(margin),left:twips(margin),right:twips(margin),footer:twips(36),
    }}},footers:{default:footer},children,
  }]}));
}

// Render CJK type locally at 216 dpi. No form data is sent to a font service.
export async function pdfBlob(data, pages) {
  const {PDFDocument} = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(titleOf(pages));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * 3);
  canvas.height = Math.ceil(height * 3);
  const ctx = canvas.getContext("2d");
  ctx.scale(canvas.width / width,canvas.height / height);
  const serif = '"Times New Roman","Songti SC","SimSun","Noto Serif CJK SC",serif';
  const sans = '"Heiti SC","SimHei","PingFang SC","Microsoft YaHei",sans-serif';
  function write(text, x, y, span, size, leading, {bold, indent, align="left"}={}) {
    ctx.font = (bold ? "bold " : "") + size + "px " + (bold ? sans : serif);
    ctx.textAlign = align;
    const offset = align === "center" ? span / 2 : align === "right" ? span : 0;
    let first = indent ? 2 * size : 0;
    let line = "";
    const draw = () => {
      if (y + leading > height - 58) throw new Error("内容超出页面，请缩短填写内容后重新下载。");
      ctx.fillText(line, x + offset + first, y + (leading + size * .7) / 2);
      y += leading;
      first = 0;
    };
    for (const c of String(text)) {
      if (line && ctx.measureText(line + c).width > span - first && !/[，。；：、？！）】》]/.test(c)) {
        draw();
        line = "";
      }
      line += c;
    }
    draw();
    return y;
  }
  for (const [index, page] of pages.entries()) {
    const {title, subtitle, fields, sections=[], signatures} = page;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = "#000";
    let y = margin;
    if (fields?.length) {
      y = write(title,margin,y+99,textWidth,32,51,{bold:true,align:"center"});
      if (subtitle) y = write(subtitle,margin,y,textWidth,17,34,{align:"center"});
      y += 124;
      const left = (width - 414) / 2;
      for (const [label,value] of fields) {
        const a = write(labelText(label),left,y,167,14,23,{align:"right"});
        const b = write(value,left+167,y,247,14,23,{align:"center"});
        y = Math.max(a,b);
        ctx.fillRect(left+167,y,247,.7);
        y += 38;
      }
    } else {
      const {size,leading} = bodyStyle(page);
      if (title) y = write(title,margin,y,textWidth,18,31,{bold:true,align:"center"}) + 9;
      if (subtitle) y = write(subtitle,margin,y,textWidth,14,28,{align:"center"});
      for (const {heading,lines} of sections) {
        if (heading) y = write(heading,margin,y+9,textWidth,14,25,{bold:true}) + 4;
        for (const line of lines) y = write(line,margin,y,textWidth,size,leading,{indent:true}) + 4;
      }
      if (signatures) {
        y += 34;
        for (const [i, cells] of signatureRows(signatures).entries()) {
          const ends = cells.map((line,j)=>write(line,margin+j*244,y,211,12,23));
          y = Math.max(y + signatureHeights[i],...ends);
        }
      }
    }
    ctx.font = "9px " + serif;
    ctx.textAlign = "center";
    ctx.fillText(notice + "　　　　第 " + (index+1) + " 页　共 " + pages.length + " 页",width/2,height-36);
    const png = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
    const image = await pdf.embedPng(await png.arrayBuffer());
    pdf.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
  }
  return new Blob([await pdf.save()], {type:"application/pdf"});
}
