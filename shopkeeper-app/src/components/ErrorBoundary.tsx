import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error.'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ShopkeeperErrorBoundary]', error?.message, info?.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <Text style={styles.emoji}>⚠️</Text>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.message}>
            The app hit an unexpected issue. Tap below to recover safely.
          </Text>
          <TouchableOpacity onPress={this.handleReset} style={styles.btn} activeOpacity={0.85}>
            <Text style={styles.btnText}>Reload Screen</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  emoji: { fontSize: 40, marginBottom: 12 },
  title: { fontSize: 19, fontWeight: '900', color: '#171717', marginBottom: 6, textAlign: 'center' },
  message: { fontSize: 13.5, color: '#4B5563', textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  btn: {
    backgroundColor: '#FFE500',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12
  },
  btnText: { fontSize: 14, fontWeight: '800', color: '#171717' }
});
