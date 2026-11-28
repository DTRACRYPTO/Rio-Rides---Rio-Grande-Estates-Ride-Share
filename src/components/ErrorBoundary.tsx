import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {hasError: true, message: error.message || 'Unexpected error'};
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E5E0D8] rounded-2xl p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-zinc-900">Something went wrong</h2>
            <p className="mt-2 text-sm text-zinc-600 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 rounded-xl bg-[#0D7377] text-white text-sm font-medium hover:bg-[#09595C] transition-colors"
            >
              Reload Rio Rides
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
