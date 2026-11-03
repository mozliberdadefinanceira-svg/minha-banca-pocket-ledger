// Configuração de distribuição e PWA da aplicação Minha Banca
import { APP_VERSION, APP_BUILD_DATE } from "./version";

export interface AndroidAppReleaseInfo {
  version: string;
  buildDate: string;
  appName: string;
  packageName: string;
  fileSizeApprox: string;
  hasDirectApk: boolean;
  minAndroidVersion: string;
  instructions: {
    step: number;
    title: string;
    description: string;
  }[];
}

export function getAndroidReleaseInfo(): AndroidAppReleaseInfo {
  return {
    appName: "Minha Banca",
    packageName: "com.minhabanca.app",
    version: APP_VERSION,
    buildDate: APP_BUILD_DATE,
    fileSizeApprox: "PWA (Web App)",
    hasDirectApk: false,
    minAndroidVersion: "Qualquer versão com navegador moderno",
    instructions: [
      {
        step: 1,
        title: "Abra o menu do navegador",
        description:
          "No Google Chrome ou Edge no seu telemóvel, toque nos três pontos no canto superior direito.",
      },
      {
        step: 2,
        title: "Selecione «Instalar aplicação»",
        description:
          "Ou escolha «Adicionar ao ecrã inicial» para criar um atalho direto com acesso offline.",
      },
      {
        step: 3,
        title: "Aplicação nativa em breve",
        description:
          "O novo aplicativo nativo oficial está em desenvolvimento avançado e será disponibilizado em breve.",
      },
    ],
  };
}
