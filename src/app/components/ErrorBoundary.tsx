import { Component, ErrorInfo, ReactNode } from "react";
import Logo from "./Logo";
import { RotateCcw, AlertTriangle } from "lucide-react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error caught by ErrorBoundary:", error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          id="error-boundary-screen"
          className="min-h-screen w-full bg-[#F3EDE2] flex flex-col items-center justify-center p-4 sm:p-6 text-center"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-neutral-100 flex flex-col items-center space-y-6">
            <div className="p-4 bg-orange-50 text-[#F97316] rounded-2xl">
              <Logo size={64} />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center space-x-2 bg-red-50 text-red-600 px-3 py-1 rounded-full text-xs font-bold">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Ocorreu um erro inesperado</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-neutral-800 tracking-tight">
                Minha <span className="text-[#F97316]">Banca</span>
              </h1>
              <p className="text-xs text-neutral-500 leading-relaxed">
                Não foi possível carregar esta tela temporariamente. O aplicativo guardou os seus
                dados de forma segura.
              </p>
            </div>

            {this.state.error && (
              <div className="w-full bg-neutral-900 text-neutral-300 text-[11px] font-mono p-3 rounded-xl text-left overflow-x-auto max-h-32 border border-neutral-800">
                <p className="text-red-400 font-bold mb-1">{this.state.error.toString()}</p>
                {this.state.errorInfo?.componentStack && (
                  <p className="text-neutral-500 text-[9px]">
                    {this.state.errorInfo.componentStack.slice(0, 300)}
                  </p>
                )}
              </div>
            )}

            <button
              onClick={this.handleReset}
              className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white font-bold py-3.5 px-6 rounded-2xl shadow-lg shadow-orange-500/20 active:scale-95 transition-all flex items-center justify-center space-x-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 stroke-[2.5]" />
              <span>Recarregar e Voltar ao Início</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
