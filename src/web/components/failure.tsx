import { Component, type ReactNode } from "react";

interface Props {
  /** What the children are drawn from. They are tried again when it changes. */
  data: unknown;
  children: ReactNode;
}

/** Shows a message in place of a page that can't be drawn, which would otherwise be left blank. */
export class Failure extends Component<Props, { error?: unknown }> {
  state: { error?: unknown } = {};

  static getDerivedStateFromError(error: unknown) {
    // Something other than an Error can be thrown too, even undefined.
    return { error: error ?? "Unknown error" };
  }

  componentDidUpdate({ data }: Props) {
    if (this.state.error !== undefined && data !== this.props.data)
      this.setState({ error: undefined });
  }

  render() {
    const { error } = this.state;
    if (error === undefined) return this.props.children;
    return (
      <main className="mx-auto max-w-lg px-5 py-24">
        <div className="card p-6">
          <h1 className="mb-2 text-xl font-medium">Can't show this page</h1>
          <p className="mb-2 text-sm">
            Something went wrong while drawing it. It is tried again when the
            Dashboard or a Tile changes, or when you reload the page.
          </p>
          <p className="text-sm">
            <code className="break-words">{String(error)}</code>
          </p>
        </div>
      </main>
    );
  }
}
