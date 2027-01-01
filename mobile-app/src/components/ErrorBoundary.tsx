import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred.'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[JesFi ErrorBoundary] Unhandled render error:', error, info?.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <View style={styles.card}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>JesFi</Text>
            </View>
            <Text style={styles.title}>Something went wrong</Text>
            <Text style={styles.subtitle}>
              The app ran into an unexpected display issue. Tap below to reload and continue.
            </Text>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={this.handleReload}
              style={styles.reloadBtn}
              accessibilityRole="button"
              accessibilityLabel="Reload App"
            >
              <Text style={styles.reloadBtnText}>Reload App</Text>
            </TouchableOpacity>
            {Boolean(this.state.errorMessage) && (
              <Text style={styles.diagnosticText} numberOfLines={3}>
                {this.state.errorMessage}
              </Text>
            )}
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF5B8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    elevation: 3
  },
  badge: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    marginBottom: 14
  },
  badgeText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#171717'
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#171717',
    marginBottom: 8,
    textAlign: 'center'
  },
  subtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20
  },
  reloadBtn: {
    width: '100%',
    height: 46,
    backgroundColor: '#FFE500',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reloadBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#171717'
  },
  diagnosticText: {
    marginTop: 12,
    fontSize: 11,
    color: '#9CA3AF',
    textAlign: 'center',
    lineHeight: 15
  }
});

export default ErrorBoundary;
