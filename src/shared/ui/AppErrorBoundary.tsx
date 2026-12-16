import React from 'react';
import { Appearance, Pressable, StyleSheet, Text, View } from 'react-native';
import { buildTheme } from '../../theme/tokens';
import { copyTextToClipboard } from '../clipboard/clipboard';
import { flushDiagnosticLogsSync, logError } from '../diagnostics/logger';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
  resetSeed: number;
  copied: boolean;
}

/**
 * 根级渲染崩溃兜底边界：
 * 捕获任意子树的未处理渲染/生命周期异常，避免白屏闪退；
 * 仅展示精简错误摘要（绝不输出账本数据或敏感凭据），支持深色模式与一键安全重载。
 */
export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    error: null,
    resetSeed: 0,
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logError('app', 'error_boundary_caught', error.message || '界面渲染异常', {
      name: error.name,
      stack: error.stack ?? null,
      componentStack: info.componentStack ?? '',
    });
    flushDiagnosticLogsSync();
    console.error('[AppErrorBoundary]', error.name, error.message, info.componentStack);
  }

  private handleReload = (): void => {
    this.setState((prev) => ({
      error: null,
      copied: false,
      resetSeed: prev.resetSeed + 1,
    }));
  };

  private handleCopySummary = (): void => {
    const err = this.state.error;
    if (!err) {
      return;
    }
    const summary = `ZeroTally 异常摘要\n${err.name}: ${err.message}`;
    copyTextToClipboard(summary);
    this.setState({ copied: true });
  };

  render(): React.ReactNode {
    if (!this.state.error) {
      return <React.Fragment key={this.state.resetSeed}>{this.props.children}</React.Fragment>;
    }

    const theme = buildTheme(Appearance.getColorScheme() === 'dark' ? 'dark' : 'light');
    const errorTitle = `${this.state.error.name || 'Error'}: ${this.state.error.message || '未知界面异常'}`;

    return (
      <View style={[styles.root, { backgroundColor: theme.colors.surfaceGrouped }]}>
        <View style={[styles.card, { backgroundColor: theme.colors.surfaceRaised }]}>
          <Text
            style={[
              styles.badge,
              {
                backgroundColor: theme.colors.actionSubtle,
                color: theme.colors.actionTextOnSubtle,
              },
            ]}
          >
            安全恢复
          </Text>
          <Text style={[styles.title, { color: theme.colors.text }]}>页面遇到意外错误</Text>
          <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
            本地 SQLite 账本数据完好无损。你可以直接重新加载界面，或复制异常摘要用于排查。
          </Text>

          <View style={[styles.summaryBox, { backgroundColor: theme.colors.surface }]}>
            <Text numberOfLines={4} style={[styles.summaryText, { color: theme.colors.textSecondary }]}>
              {errorTitle}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重新加载界面"
            onPress={this.handleReload}
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: theme.colors.action },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.primaryBtnText, { color: theme.colors.onAction }]}>重新加载界面</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="复制异常摘要"
            onPress={this.handleCopySummary}
            style={({ pressed }) => [
              styles.secondaryBtn,
              { backgroundColor: theme.colors.chipInactive },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: theme.colors.textSecondary }]}>
              {this.state.copied ? '已复制异常摘要' : '复制异常摘要'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 16,
    padding: 24,
  },
  badge: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  summaryBox: {
    borderRadius: 10,
    padding: 12,
    marginTop: 16,
  },
  summaryText: {
    fontSize: 12,
    lineHeight: 18,
  },
  primaryBtn: {
    marginTop: 20,
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryBtn: {
    marginTop: 10,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
