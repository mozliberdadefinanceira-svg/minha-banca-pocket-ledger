import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ChevronLeft, CheckCircle2, Award, Sparkles } from "lucide-react";
import { OnboardingQuestion } from "../types";
import { CountryCode } from "../lib/country";

interface OnboardingProps {
  fullName: string;
  shopName: string;
  country: CountryCode;
  avatarPhoto?: string;
  isLoading?: boolean;
  errorMessage?: string;
  onComplete: (answers: Record<string, string>) => void;
  onBackToRegister: () => void;
}

const getQuestions = (country: CountryCode): OnboardingQuestion[] => [
  {
    id: 1,
    question:
      country === "BR"
        ? "Qual é o principal tipo de produto vendido na sua loja?"
        : "Qual é o principal tipo de produto vendido na sua banca?",
    options: [
      "Mercearia e Alimentos (Arroz, óleo, massas, etc.)",
      "Bebidas, frescos e gelados",
      "Vestuário, calçado e cosméticos",
      "Telemóveis, recargas e eletrónicos",
    ],
  },
  {
    id: 2,
    question: "Quantas pessoas trabalham no negócio atualmente?",
    options: [
      "Apenas eu (Trabalho por conta própria)",
      "Eu e um parceiro ou familiar",
      "2 a 3 funcionários contratados",
      "Mais de 3 funcionários",
    ],
  },
  {
    id: 3,
    question: "Como faz o controlo de estoque e vendas atualmente?",
    options: [
      "De cabeça / Sem registo fixo",
      "Num caderno ou papel",
      "Mensagens ou notas no telemóvel",
      "Uso outra aplicação ou sistema digital",
    ],
  },
  {
    id: 4,
    question: "Qual é o maior desafio do seu negócio hoje em dia?",
    options: [
      "Falta de capital de giro para comprar mais estoque",
      "Perdas por produtos expirados ou estragados",
      'Gestão de "fiado" (dívidas pendentes de clientes)',
      "Muita concorrência na minha zona de vendas",
    ],
  },
  {
    id: 5,
    question: "Com que frequência compra novos produtos para o estoque?",
    options: ["Diariamente", "2 a 3 vezes por semana", "Semanalmente", "Mensalmente"],
  },
  {
    id: 6,
    question: 'Qual é o seu principal objetivo ao usar o "Minha Banca"?',
    options: [
      "Organizar as contas e saber se estou a ter lucro real",
      "Parar de perder dinheiro com fiados não pagos",
      "Controlar melhor a entrada e saída de estoque",
      "Ter um registo profissional para expandir o negócio",
    ],
  },
];

export default function Onboarding({
  fullName,
  shopName,
  country,
  avatarPhoto,
  isLoading,
  errorMessage,
  onComplete,
  onBackToRegister,
}: OnboardingProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const ONBOARDING_QUESTIONS = getQuestions(country);

  const handleAnswerSelect = (option: string) => {
    const questionKey = `q${ONBOARDING_QUESTIONS[currentIndex].id}`;
    const updatedAnswers = { ...answers, [questionKey]: option };
    setAnswers(updatedAnswers);

    // Auto-advance to next question or final summary
    if (currentIndex < ONBOARDING_QUESTIONS.length - 1) {
      setCurrentIndex(currentIndex + 1);
    } else {
      setCurrentIndex(ONBOARDING_QUESTIONS.length);
    }
  };

  const handleBack = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    } else {
      onBackToRegister();
    }
  };

  const isReviewScreen = currentIndex === ONBOARDING_QUESTIONS.length;

  return (
    <div
      id="onboarding-root"
      className="min-h-screen bg-[#F3EDE2] flex flex-col justify-between px-6 py-8 overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <button
          id="onboarding-back-btn"
          onClick={handleBack}
          className="p-2 rounded-xl hover:bg-neutral-100 transition-colors cursor-pointer text-neutral-600 flex items-center space-x-1"
        >
          <ChevronLeft className="w-5 h-5 text-neutral-800" />
          <span className="text-xs font-bold text-neutral-600">Voltar</span>
        </button>
        <span className="text-xs font-extrabold text-[#F97316] bg-orange-50 px-3 py-1 rounded-full border border-orange-100">
          {isReviewScreen ? "Resumo Final" : `Pergunta ${currentIndex + 1} de 6`}
        </span>
      </div>

      {/* Progress Bar */}
      {!isReviewScreen && (
        <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden mb-8">
          <motion.div
            className="h-full bg-[#F97316] rounded-full"
            initial={{ width: `${(currentIndex / ONBOARDING_QUESTIONS.length) * 100}%` }}
            animate={{ width: `${((currentIndex + 1) / ONBOARDING_QUESTIONS.length) * 100}%` }}
            transition={{ duration: 0.3 }}
          />
        </div>
      )}

      {/* Content Container */}
      <div className="flex-1 flex flex-col justify-center max-w-lg mx-auto w-full">
        <AnimatePresence mode="wait">
          {!isReviewScreen ? (
            <motion.div
              key={currentIndex}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.22 }}
              className="flex flex-col"
              id={`onboarding-step-${currentIndex}`}
            >
              <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-2 block">
                Questionário Inteligente • {currentIndex + 1}/6
              </span>

              <h2 className="text-xl font-black text-neutral-800 leading-snug mb-6">
                {ONBOARDING_QUESTIONS[currentIndex].question}
              </h2>

              <div className="space-y-3">
                {ONBOARDING_QUESTIONS[currentIndex].options.map((option, idx) => (
                  <button
                    key={idx}
                    id={`onboarding-opt-${currentIndex}-${idx}`}
                    onClick={() => handleAnswerSelect(option)}
                    className="w-full text-left p-4 rounded-2xl border-2 border-neutral-100 hover:border-[#F97316] bg-neutral-50/50 hover:bg-orange-50/20 transition-all duration-200 active:scale-[0.98] focus:outline-none flex items-center justify-between group cursor-pointer shadow-xs"
                  >
                    <span className="text-xs font-bold text-neutral-700 group-hover:text-neutral-900 leading-relaxed pr-2">
                      {option}
                    </span>
                    <span className="w-6 h-6 rounded-xl border border-neutral-200 flex items-center justify-center group-hover:border-[#F97316] group-hover:bg-[#F97316] group-hover:text-white text-neutral-400 text-xs font-bold shrink-0 transition-colors">
                      {String.fromCharCode(65 + idx)}
                    </span>
                  </button>
                ))}
              </div>

              <p className="text-[11px] text-neutral-400 text-center mt-6">
                💡 Toque na opção desejada para avançar automaticamente.
              </p>
            </motion.div>
          ) : (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.3 }}
              className="flex flex-col items-center text-center py-4"
              id="onboarding-final-step"
            >
              <div className="relative mb-4">
                {avatarPhoto ? (
                  <img
                    src={avatarPhoto}
                    alt="Perfil"
                    className="w-20 h-20 rounded-full object-cover border-4 border-[#F97316] shadow-md"
                  />
                ) : (
                  <div className="w-20 h-20 bg-gradient-to-tr from-[#F97316] to-amber-500 text-white rounded-full flex items-center justify-center font-black text-2xl shadow-md border-4 border-white">
                    {fullName ? fullName.trim().charAt(0).toUpperCase() : "B"}
                  </div>
                )}
                <div className="absolute -bottom-1 -right-1 p-1.5 bg-emerald-500 text-white rounded-full shadow-md">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>

              <h2 className="text-2xl font-black text-neutral-800 mb-1">Tudo Pronto!</h2>
              <p className="text-xs text-neutral-500 mb-6 max-w-sm">
                Obrigado, <span className="font-bold text-neutral-800">{fullName}</span>. Analisámos
                o perfil do negócio <span className="font-bold text-[#F97316]">{shopName}</span> e
                configurámos o seu assistente.
              </p>

              {/* Profile Summary Card */}
              <div className="w-full bg-neutral-50 rounded-2xl p-5 border border-neutral-200 text-left mb-6 space-y-3 shadow-xs">
                <div className="flex items-center space-x-2 text-neutral-800 font-black border-b border-neutral-200 pb-2.5">
                  <Award className="w-5 h-5 text-[#F97316]" />
                  <span className="text-xs uppercase tracking-wider">Perfil da sua Banca</span>
                </div>
                <div className="text-xs space-y-2 text-neutral-600">
                  <p>
                    <strong className="text-neutral-800 font-bold">Produto Principal:</strong>{" "}
                    {answers.q1 || "Não especificado"}
                  </p>
                  <p>
                    <strong className="text-neutral-800 font-bold">Equipa:</strong>{" "}
                    {answers.q2 || "Não especificado"}
                  </p>
                  <p>
                    <strong className="text-neutral-800 font-bold">Foco Principal:</strong>{" "}
                    {answers.q6 || "Não especificado"}
                  </p>
                </div>
              </div>

              {errorMessage && (
                <div className="w-full bg-red-50 border border-red-200 text-red-700 text-xs p-3.5 rounded-xl mb-4 font-medium text-left">
                  {errorMessage}
                </div>
              )}

              <button
                id="onboarding-create-account-btn"
                onClick={() => {
                  if (!isLoading) {
                    onComplete(answers);
                  }
                }}
                disabled={isLoading}
                className={`w-full bg-[#F97316] text-white font-black py-4 rounded-xl shadow-lg transition-all duration-200 cursor-pointer flex items-center justify-center space-x-2 text-sm ${isLoading ? "opacity-50 pointer-events-none" : "hover:bg-[#ea580c] active:scale-98"}`}
              >
                <Sparkles className="w-4 h-4 text-orange-200" />
                <span>{isLoading ? "A criar conta..." : "Criar Minha Conta"}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Footer Branding */}
      <div className="mt-6 text-center text-[10px] text-neutral-400 font-medium">
        Minha Banca • Gestão Comercial Inteligente
      </div>
    </div>
  );
}
