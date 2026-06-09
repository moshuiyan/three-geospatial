import { TempNode, NodeBuilder, TextureNode } from 'three/webgpu';
import { Node } from '../../vendor/webgpu';
export declare class MoonNode extends TempNode {
    static get type(): string;
    rayDirectionECEF?: Node;
    colorNode?: TextureNode | null;
    displacementNode?: TextureNode | null;
    angularRadius: import('three/webgpu').UniformNode<number>;
    intensity: import('three/webgpu').UniformNode<number>;
    displacementScale: import('three/webgpu').UniformNode<number>;
    constructor();
    setup(builder: NodeBuilder): unknown;
}
