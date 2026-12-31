import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{children: React.ReactNode}, State> {
  state: State = {hasError: false, message: ''};

  static getDerivedStateFromError(error: Error): State {
    return {hasError: true, message: error.message || 'An unexpected error occurred.'};
  }

  componentDidCatch(error: Error) {
    console.error('KingsBridge UI ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-kb-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-kb-surface border border-kb-border p-8 rounded-lg space-y-4">
            <h1 className="font-serif text-2xl font-semibold text-kb-ink">Something went wrong</h1>
            <p className="text-sm text-kb-muted leading-relaxed">
              We encountered an issue while updating your workspace. Please refresh the page to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
