import { useEffect, useState } from 'react';

interface Props {
  onRegister: () => void;
  onLogin: () => void;
}

const REF_KEYS = ['ref', 'convite', 'invite', 'partner', 'parceiro', 'codigo', 'code', 'p', 'c'];

function CTA({ onClick, children, big }: { onClick: () => void; children: React.ReactNode; big?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`inline-block rounded-2xl bg-[#F97316] font-black uppercase tracking-wide text-white shadow-lg shadow-orange-500/30 transition hover:bg-[#ea580c] active:scale-95 ${big ? 'px-8 py-5 text-base' : 'px-6 py-4 text-sm'}`}
    >
      {children}
    </button>
  );
}

function Hl({ children }: { children: React.ReactNode }) {
  return <em className="not-italic text-[#F97316]">{children}</em>;
}

function Shot({ src, alt, label = 'Ecrã real · dados de exemplo' }: { src: string; alt: string; label?: string }) {
  return (
    <figure className="mx-auto w-full max-w-sm">
      <figcaption className="mb-2 text-center text-[11px] font-bold uppercase tracking-widest text-neutral-400">{label}</figcaption>
      <img src={src} alt={alt} loading="lazy" className="w-full rounded-3xl border border-neutral-200 shadow-xl" />
    </figure>
  );
}

function Feature({ tag, title, paras, bullets, cta, onCta, visual, reverse }: {
  tag: string; title: React.ReactNode; paras: string[]; bullets?: string[]; cta: string; onCta: () => void; visual: React.ReactNode; reverse?: boolean;
}) {
  return (
    <section className="px-5 py-16">
      <div className={`mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-2 ${reverse ? 'md:[&>*:first-child]:order-2' : ''}`}>
        {visual}
        <div>
          <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">{tag}</p>
          <h3 className="mb-4 text-3xl font-black leading-tight text-neutral-900">{title}</h3>
          {paras.map((p) => <p key={p} className="mb-3 text-neutral-600">{p}</p>)}
          {bullets && (
            <ul className="my-5 space-y-2">
              {bullets.map((b) => (
                <li key={b} className="flex gap-2 font-semibold text-neutral-800"><span className="text-[#F97316]">✓</span>{b}</li>
              ))}
            </ul>
          )}
          <CTA onClick={onCta}>{cta}</CTA>
        </div>
      </div>
    </section>
  );
}

const faqs: [string, string][] = [
  ['É difícil de usar?', 'Não. Se usas WhatsApp, usas o Kontrolo. E se preferires, escreves ou falas ao Ajudante e ele regista por ti.'],
  ['Preciso instalar alguma coisa?', 'Não. Abre no navegador do telemóvel, computador ou tablet. Se quiseres, adicionas ao ecrã inicial e abre como uma app.'],
  ['Preciso perceber de contabilidade?', 'Não. Registas como no caderno e o Kontrolo faz as contas por ti.'],
  ['Quanto custa e como pago?', '147 MT/mês para os primeiros 500 negócios, cerca de 4,90 MT por dia. Pagas por M-Pesa ou e-Mola dentro do Kontrolo.'],
  ['O preço mantém-se?', 'Sim. Quem entra nos primeiros 500 negócios mantém este preço enquanto a subscrição estiver activa.'],
  ['Criar a conta custa alguma coisa?', 'Crias a conta em 1 minuto e activas a subscrição por M-Pesa ou e-Mola dentro do Kontrolo.'],
  ['A cobrança é automática? Posso cancelar?', 'Pagas cada mês por M-Pesa ou e-Mola dentro do Kontrolo. Se não renovares, a subscrição termina e não há mais cobranças.'],
  ['E se eu parar de pagar, perco os meus dados?', 'Os teus registos pertencem a ti. Se a subscrição terminar, ao renovar voltas a ter acesso aos teus dados.'],
  ['Os meus dados estão seguros?', 'Cada negócio só vê os seus próprios dados, protegidos por conta e palavra-passe. Não vendemos nem partilhamos os teus dados.'],
  ['Posso ter funcionários a usar?', 'Sim, podes dar acesso à tua equipa. Fala connosco se precisares de ajuda a configurar.'],
  ['Funciona sem internet?', 'Precisas de internet (Wi-Fi ou dados móveis) para usar o Kontrolo e guardar os teus registos.'],
  ['E se eu tiver dúvidas ou problemas?', 'Falas connosco dentro do Kontrolo e ajudamos-te a resolver.'],
];

const compare: [string, string, string][] = [
  ['Cotação', 'Horas no Word, sem IVA certo', '1 minuto, PDF profissional'],
  ['Dívidas', '“Acho que o João ainda deve”', 'Nome, valor e dias de atraso'],
  ['Gastos', 'Somem sem se notar', 'Por tipo, com alertas'],
  ['Lucro', 'Contas de cabeça', 'Lucro real e nota de saúde'],
  ['Stock', 'Contar tudo à mão', 'Desconta a cada venda'],
];

const testimonials = [
  'Passámos a ter controlo das entradas e saídas. O processo de venda ficou mais rápido e conseguimos acompanhar melhor o stock.',
  'Antes controlava as vendas no caderno e não sabia o lucro real. Agora acompanho a facturação no telefone e vejo melhor os números.',
  'O inventário ficou muito mais rápido e as cotações e facturas passaram a sair com uma apresentação mais profissional.',
];

export default function SalesLanding({ onRegister, onLogin }: Props) {
  const [open, setOpen] = useState<number | null>(null);

  // Keep partner/referral code so the sign-up form is pre-filled
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const hp = new URLSearchParams(window.location.hash.split('?')[1] || '');
      let ref: string | null = null;
      for (const k of REF_KEYS) { ref = sp.get(k) || hp.get(k); if (ref) break; }
      if (ref && ref.trim().length >= 3) localStorage.setItem('minha_banca_ref_code', decodeURIComponent(ref).trim().toUpperCase());
    } catch { /* ignore */ }
  }, []);

  const go = onRegister;

  return (
    <div className="min-h-screen bg-[#FBF8F3] text-neutral-900">
      <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-[#FBF8F3]/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3">
          <span className="text-xl font-black">Kontrolo<span className="text-[#F97316]">.</span></span>
          <div className="flex items-center gap-2">
            <button onClick={onLogin} className="rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">Entrar</button>
            <button onClick={go} className="rounded-xl bg-[#F97316] px-4 py-2 text-sm font-black text-white">Criar conta</button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="px-5 pb-16 pt-12">
        <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-2">
          <div>
            <p className="mb-3 text-sm font-bold text-[#F97316]">Para lojas, prestadores de serviço e pequenas empresas em Moçambique</p>
            <h1 className="mb-5 text-4xl font-black leading-[1.05] md:text-5xl">Controla o dinheiro do teu negócio <Hl>no telemóvel.</Hl></h1>
            <p className="mb-7 text-lg text-neutral-600">A app de gestão para pequenos negócios em Moçambique: cotações profissionais, dívidas em dia, gastos e lucro real. Sem caderno, sem Excel, sem contas de cabeça.</p>
            <CTA onClick={go} big>Quero o Kontrolo — 147 MT/mês</CTA>
            <p className="mt-3 text-sm text-neutral-500">Crias a conta em 1 minuto e activas por M-Pesa ou e-Mola dentro do Kontrolo.<br />Cerca de 4,90 MT por dia · M-Pesa ou e-Mola</p>
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-neutral-700">
              <span>✓ Funciona no telemóvel e no computador</span><span>✓ Sem instalar nada</span><span>✓ Sem perceber de contabilidade</span>
            </div>
            <p className="mt-6 text-sm text-neutral-600"><b className="text-neutral-900">Já tens conta?</b> <button onClick={onLogin} className="font-bold text-[#F97316] underline">Entrar</button></p>
          </div>
          <Shot src="/landing/app-dash.webp" alt="Painel do negócio no Kontrolo: saldo, vendas, lucro, despesas e por receber" />
        </div>
      </section>

      <section className="bg-neutral-900 px-5 py-6 text-center text-white">
        <p className="text-lg"><b className="text-[#F97316]">+50</b> negócios já usam o Kontrolo em Moçambique</p>
        <p className="text-sm text-neutral-400">Cotações · Vendas · Dívidas · Gastos · Stock · Lucro</p>
      </section>

      <Feature tag="Cotações" title={<>O cliente pede preço. <Hl>Quem responde primeiro, ganha.</Hl></>}
        paras={['Fazer cotação no Word ou à mão leva horas e sai com ar de amador.', 'Enquanto preparas, o cliente já fechou com outro.', 'No Kontrolo fazes uma cotação assim em 1 minuto, no telemóvel.']}
        bullets={['Logótipo, NUIT, IVA e valor por extenso automáticos', 'Condições, prazo e dados para pagamento', 'PDF pelo WhatsApp num toque', 'Vês quanto está à espera de resposta']}
        cta="Quero fazer cotações assim" onCta={go}
        visual={<Shot src="/landing/cotacao-a4.webp" label="Cotação feita no Kontrolo" alt="Exemplo de cotação profissional A4 feita no Kontrolo" />} />

      <Feature reverse tag="Dívidas" title={<>Quanto dinheiro <Hl>te devem</Hl> agora?</>}
        paras={['“Pago na sexta”… e já lá vão três meses.', 'No caderno ninguém sabe quem deve, quanto e desde quando. E dinheiro esquecido não volta.', 'No Kontrolo cada dívida tem nome, valor e data, e vês logo quem está atrasado.']}
        bullets={['Total que te devem e que deves, num ecrã', 'Cliente pagou? Um toque e entra no caixa', 'Recibo pelo WhatsApp']}
        cta="Quero controlar as dívidas" onCta={go}
        visual={<Shot src="/landing/app-contas.webp" alt="Ecrã de dívidas e contas do Kontrolo" />} />

      <Feature tag="Vendas e stock" title={<>Vendes todos os dias. <Hl>E o stock, bate certo?</Hl></>}
        paras={['Contar prateleira à mão leva horas e nunca bate certo.', 'Quando damos conta, o produto que mais vende acabou e o cliente foi comprar ao vizinho.', 'No Kontrolo cada venda desconta do stock e avisa antes de acabar.']}
        bullets={['Venda registada em segundos, a pronto ou a crédito', 'Stock actualizado a cada venda', 'Aviso quando um produto está a acabar']}
        cta="Quero controlar vendas e stock" onCta={go}
        visual={
          <div className="mx-auto w-full max-w-sm rounded-3xl border border-neutral-200 bg-white p-6 shadow-xl">
            <p className="mb-4 text-[11px] font-bold uppercase tracking-widest text-neutral-400">Exemplo</p>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between"><span>Venda registada</span><b>2 × Cimento 50kg</b></div>
              <div className="flex justify-between"><span>Total</span><b>1 300 MT</b></div>
              <div className="flex justify-between"><span>Stock de cimento</span><b>38 → 36</b></div>
              <p className="rounded-xl bg-orange-50 p-3 font-semibold text-orange-700">⚠ Faltam 5 sacos para o mínimo. Hora de repor.</p>
            </div>
          </div>
        } />

      <Feature reverse tag="Gastos" title={<>O dinheiro entra… <Hl>e para onde vai?</Hl></>}
        paras={['Renda, salários, transporte, EDM, crédito. Pouco a pouco, o dinheiro desaparece.', 'No fim do mês sobra menos do que pensavas e não sabes porquê.', 'O Kontrolo mostra cada gasto por tipo e avisa quando algum sobe demais.']}
        bullets={['Gastos do negócio separados por tipo', 'Alerta quando um gasto dispara', 'Contas a pagar com data, para não haver surpresas']}
        cta="Quero ver para onde vai o dinheiro" onCta={go}
        visual={<Shot src="/landing/app-gastos.webp" alt="Ecrã do Kontrolo a mostrar para onde foi o dinheiro" />} />

      <Feature tag="Lucro" title={<>Vendes muito, mas <Hl>quanto ganhas mesmo?</Hl></>}
        paras={['Vender não é ganhar.', 'Sem tirar o custo dos produtos, os gastos e o que ainda te devem, estás a adivinhar.', 'O Kontrolo faz as contas e dá uma nota de 0 a 100 à saúde do teu negócio.']}
        bullets={['Lucro real do mês, sem contas de cabeça', 'Quantos dias o caixa aguenta', 'Alertas com o que fazer a seguir']}
        cta="Quero saber o meu lucro real" onCta={go}
        visual={<Shot src="/landing/app-rel.webp" alt="Relatório do Kontrolo com a nota de saúde do negócio" />} />

      {/* Ajudante */}
      <section className="bg-white px-5 py-16">
        <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Fácil de usar</p>
            <h2 className="mb-4 text-3xl font-black">Não gostas de formulários? <Hl>Escreve ou fala.</Hl></h2>
            <p className="mb-6 text-neutral-600">Diz ao Ajudante o que aconteceu, como numa mensagem de WhatsApp. Ele prepara o registo e só guarda quando confirmas.</p>
            <CTA onClick={go}>Quero experimentar o Ajudante</CTA>
          </div>
          <div className="mx-auto w-full max-w-sm space-y-3 rounded-3xl bg-[#E9F5E9] p-5 text-sm shadow-xl">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-[#D9FDD3] px-4 py-2">vendi 2 sacos de cimento ao João, paga sexta</p>
            <p className="w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-2">Venda a crédito: <b>2 × Cimento 50kg = 1 300 MT</b>. Cliente: João. Confirmar?</p>
            <p className="ml-auto w-fit rounded-2xl rounded-tr-sm bg-[#D9FDD3] px-4 py-2">sim</p>
            <p className="w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-2">Feito ✓ Stock actualizado e dívida registada.</p>
          </div>
        </div>
      </section>

      {/* Video */}
      <section className="px-5 py-16 text-center">
        <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Veja a funcionar</p>
        <h2 className="mb-8 text-3xl font-black">30 segundos e percebes <Hl>tudo</Hl>.</h2>
        <div className="mx-auto mb-8 grid max-w-4xl gap-6 md:grid-cols-2">
          {[['/landing/video-cotacoes.webp', 'Cotação profissional em segundos', 'Do pedido do cliente ao PDF no WhatsApp.'], ['/landing/video-dividas.webp', 'Quanto dinheiro te devem?', 'Cada dívida com nome, valor e data.']].map(([src, t, d]) => (
            <div key={t} className="overflow-hidden rounded-3xl border border-neutral-200 bg-white text-left shadow-lg">
              <img src={src} alt={t} loading="lazy" className="w-full" />
              <div className="p-4"><b className="block">{t}</b><span className="text-sm text-neutral-600">{d}</span></div>
            </div>
          ))}
        </div>
        <CTA onClick={go}>Gostei, quero começar</CTA>
      </section>

      {/* Compare */}
      <section className="bg-white px-5 py-16">
        <div className="mx-auto max-w-3xl text-center">
          <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Antes e depois</p>
          <h2 className="mb-8 text-3xl font-black">Caderno ou <Hl>Kontrolo</Hl>?</h2>
          <div className="mb-8 overflow-hidden rounded-3xl border border-neutral-200 text-left text-sm">
            <div className="grid grid-cols-3 bg-neutral-100 font-black"><span className="p-3" /><span className="p-3 text-neutral-500">Caderno / memória</span><span className="p-3 text-[#F97316]">Kontrolo</span></div>
            {compare.map(([a, b, c]) => (
              <div key={a} className="grid grid-cols-3 border-t border-neutral-200"><b className="p-3">{a}</b><span className="p-3 text-neutral-500">✕ {b}</span><span className="p-3 font-semibold">✓ {c}</span></div>
            ))}
          </div>
          <CTA onClick={go}>Quero deixar o caderno</CTA>
        </div>
      </section>

      {/* Testimonials */}
      <section className="px-5 py-16 text-center">
        <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Quem já usa</p>
        <h2 className="mb-8 text-3xl font-black">Negócios reais, <Hl>sem caderno</Hl>.</h2>
        <div className="mx-auto mb-8 grid max-w-5xl gap-5 md:grid-cols-3">
          {testimonials.map((t) => (
            <blockquote key={t} className="rounded-3xl border border-neutral-200 bg-white p-6 text-left shadow">
              <p className="mb-3 text-[#F97316]">★★★★★</p><p className="text-neutral-700">“{t}”</p>
            </blockquote>
          ))}
        </div>
        <CTA onClick={go}>Quero o mesmo no meu negócio</CTA>
      </section>

      {/* Steps */}
      <section className="bg-white px-5 py-16 text-center">
        <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Como começar</p>
        <h2 className="mb-8 text-3xl font-black">3 passos e <Hl>já estás a usar</Hl>.</h2>
        <div className="mx-auto mb-8 grid max-w-4xl gap-5 md:grid-cols-3">
          {[['Cria a conta', 'Nome, telefone e o tipo de negócio.'], ['Activa por M-Pesa ou e-Mola', '147 MT por mês, dentro do Kontrolo.'], ['Regista a primeira venda', 'Ou faz a primeira cotação e envia ao cliente.']].map(([t, d], i) => (
            <div key={t} className="rounded-3xl bg-[#FBF8F3] p-6">
              <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#F97316] font-black text-white">{i + 1}</span>
              <b className="block">{t}</b><span className="text-sm text-neutral-600">{d}</span>
            </div>
          ))}
        </div>
        <CTA onClick={go}>Criar a minha conta</CTA>
      </section>

      {/* Pricing */}
      <section className="px-5 py-16">
        <div className="mx-auto grid max-w-5xl gap-10 md:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-black uppercase tracking-widest text-[#F97316]">Quanto custa não ter controlo?</p>
            <h2 className="mb-4 text-3xl font-black">O Kontrolo paga-se com <Hl>uma só dívida recebida</Hl>.</h2>
            <p className="mb-6 text-neutral-600">Faz as contas ao que perdes hoje sem controlo.</p>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between rounded-xl bg-white p-4"><span>Uma dívida de 500 MT esquecida</span><b className="text-red-600">− 500 MT</b></div>
              <div className="flex justify-between rounded-xl bg-white p-4"><span>Uma cotação que chegou tarde</span><b className="text-red-600">− o trabalho todo</b></div>
              <div className="flex justify-between rounded-xl bg-orange-50 p-4"><span>Kontrolo, o mês inteiro</span><b className="text-[#F97316]">147 MT</b></div>
            </div>
          </div>
          <div className="rounded-3xl bg-neutral-900 p-8 text-white shadow-2xl">
            <p className="mb-2 text-xs font-black tracking-widest text-[#F97316]">PREÇO DOS PRIMEIROS 500 NEGÓCIOS</p>
            <p className="text-5xl font-black">147 MT<span className="text-lg text-neutral-400">/ mês</span></p>
            <p className="mb-6 text-neutral-400">Cerca de 4,90 MT por dia</p>
            <ul className="mb-7 grid grid-cols-2 gap-2 text-sm">
              {['Cotações e faturas', 'Clientes e dívidas', 'Vendas e gastos', 'Stock com avisos', 'Lucro e relatórios', 'Ajudante por texto ou voz', 'Recibos por WhatsApp', 'Actualizações incluídas'].map((f) => <li key={f}><span className="text-[#F97316]">✓</span> {f}</li>)}
            </ul>
            <CTA onClick={go} big>Quero o Kontrolo agora</CTA>
            <p className="mt-4 text-sm text-neutral-400">Crias a conta em 1 minuto e activas por M-Pesa ou e-Mola dentro do Kontrolo.</p>
            <p className="mt-2 text-xs text-neutral-500">Quem entra nos primeiros 500 mantém este preço enquanto a subscrição estiver activa.</p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-white px-5 py-16">
        <div className="mx-auto max-w-3xl">
          <p className="mb-2 text-center text-xs font-black uppercase tracking-widest text-[#F97316]">Dúvidas</p>
          <h2 className="mb-8 text-center text-3xl font-black">Antes de começar.</h2>
          <div className="mb-8 divide-y divide-neutral-200 rounded-3xl border border-neutral-200">
            {faqs.map(([q, a], i) => (
              <div key={q}>
                <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between p-5 text-left font-bold">
                  {q}<span className="text-[#F97316]">{open === i ? '−' : '+'}</span>
                </button>
                {open === i && <p className="px-5 pb-5 text-neutral-600">{a}</p>}
              </div>
            ))}
          </div>
          <div className="text-center"><CTA onClick={go}>Já percebi, quero começar</CTA></div>
        </div>
      </section>

      {/* Final */}
      <section className="bg-neutral-900 px-5 py-16 text-center text-white">
        <h2 className="mb-4 text-3xl font-black">Cada dia sem controlo é dinheiro <Hl>a fugir</Hl>.</h2>
        <p className="mb-7 text-neutral-400">Começa hoje: cotações profissionais, dívidas em dia, gastos à vista e lucro real.</p>
        <CTA onClick={go} big>Quero o Kontrolo — 147 MT/mês</CTA>
        <p className="mt-4 text-sm text-neutral-400">Crias a conta em 1 minuto e activas por M-Pesa ou e-Mola dentro do Kontrolo.</p>
        <p className="mt-6 text-sm">Já tens conta? <button onClick={onLogin} className="font-bold text-[#F97316] underline">Entrar</button></p>
      </section>

      <div className="h-20 md:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-neutral-200 bg-white px-5 py-3 md:hidden">
        <div className="text-sm"><b>147 MT/mês</b><br /><span className="text-xs text-neutral-500">Cerca de 4,90 MT por dia</span></div>
        <button onClick={go} className="rounded-xl bg-[#F97316] px-5 py-3 text-sm font-black text-white">Começar</button>
      </div>
    </div>
  );
}
