import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AutoTube Studio ErrorBoundary caught error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#121826] p-6 space-y-4 shadow-xl">
          <div className="flex items-center gap-3 text-amber-400">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h1 className="text-base font-display font-semibold text-white">
              AutoTube Studio Recovered From an Error
            </h1>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Your connected YouTube account, workflow schedules, settings, and resume checkpoints are
            safely preserved.
          </p>
          <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-[11px] font-mono text-rose-300 break-words">
            {this.state.errorMessage}
          </div>
          <button
            type="button"
            onClick={this.handleReload}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload Studio</span>
          </button>
        </div>
      </div>
    );
  }
}
