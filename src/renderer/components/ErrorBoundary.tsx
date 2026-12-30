import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Copy, Home, RotateCcw, ShieldAlert } from 'lucide-react';
import i18n from '../i18n';

interface Props {
  children: ReactNode;
  onGoHome?: () => void;
}

interface State {
  hasError: boolean;
  errorText: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false, errorText: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorText: `${error.name}: ${error.message}\n${error.stack ?? ''}` };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('OPD UI ErrorBoundary caught:', error, info.componentStack);
  }

  public render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="stadium-canvas flex h-screen w-screen flex-col items-center justify-center p-8 text-[#F4F6F8]">
        <div className="chamfer-md w-full max-w-lg border border-white/10 bg-[#101419] p-8">
          <div className="mb-4 flex items-center gap-3 text-[#E5484D]">
            <ShieldAlert className="h-7 w-7" strokeWidth={1.6} />
            <h1 className="font-display text-3xl font-extrabold tracking-wide uppercase">
              {i18n.t('errorBoundary.title')}
            </h1>
          </div>
          <p className="mb-4 text-sm text-[#98A2B3]">{i18n.t('errorBoundary.desc')}</p>
          <pre className="opd-scroll mb-6 max-h-36 border border-white/10 bg-[#080A0D] p-3 text-xs text-[#E5484D]">
            {this.state.errorText}
          </pre>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(this.state.errorText)}
              className="chamfer-sm flex items-center gap-2 border border-white/15 bg-[#171D24] px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-[#B8FF2C]"
            >
              <Copy className="h-3.5 w-3.5" />
              {i18n.t('errorBoundary.copyLog')}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="chamfer-sm flex items-center gap-2 bg-[#B8FF2C] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#080A0D]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {i18n.t('errorBoundary.reload')}
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorText: '' });
                this.props.onGoHome?.();
              }}
              className="chamfer-sm flex items-center gap-2 border border-white/15 bg-[#171D24] px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-white/40"
            >
              <Home className="h-3.5 w-3.5" />
              {i18n.t('errorBoundary.goHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
