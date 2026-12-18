// Petite interface commune à onnxruntime-web (navigateur) et onnxruntime-node (tests) :
// le cœur de l'analyse ne dépend ni de l'un ni de l'autre, on lui passe le module.

export interface OrtTensor {
  data: Float32Array;
  dims: readonly number[];
}

export interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
  release?(): Promise<void>;
}

export interface OrtModule {
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(model: ArrayBuffer | Uint8Array, options?: Record<string, unknown>): Promise<OrtSession>;
  };
}

export type Progress = (fraction: number, message?: string) => void;
