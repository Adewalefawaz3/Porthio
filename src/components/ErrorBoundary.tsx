import { Component, type ReactNode } from "react";

/** If any screen crashes, show a way back instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("Porthio screen error:", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page narrow center stack" style={{ paddingTop: 80 }}>
        <h2>Something went wrong on this screen</h2>
        <p className="muted">Your messages and data are safe. Try again, or go back to your chats.</p>
        <div className="row gap" style={{ justifyContent: "center" }}>
          <button className="btn primary" onClick={() => { this.setState({ error: null }); location.reload(); }}>Try again</button>
          <a className="btn" href="/chats">Go to chats</a>
        </div>
      </div>
    );
  }
}
