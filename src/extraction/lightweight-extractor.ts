import { Edge, ExtractionError, ExtractionResult, Language, Node, NodeKind, UnresolvedReference } from '../types';
import { generateNodeId } from './tree-sitter-helpers';

type LightweightLanguage = Extract<Language, 'qml' | 'powershell' | 'protobuf'>;

interface LightweightSymbol {
  kind: NodeKind;
  name: string;
  line: number;
  column: number;
  signature?: string;
}

/**
 * Lightweight regex extractor for project formats without bundled tree-sitter
 * grammars. This deliberately extracts stable top-level symbols and references
 * rather than pretending to be a full parser.
 */
export class LightweightExtractor {
  private filePath: string;
  private source: string;
  private language: LightweightLanguage;
  private nodes: Node[] = [];
  private edges: Edge[] = [];
  private unresolvedReferences: UnresolvedReference[] = [];
  private errors: ExtractionError[] = [];

  constructor(filePath: string, source: string, language: LightweightLanguage) {
    this.filePath = filePath;
    this.source = source;
    this.language = language;
  }

  extract(): ExtractionResult {
    const startTime = Date.now();

    try {
      const fileNode = this.createFileNode();
      switch (this.language) {
        case 'qml':
          this.extractQml(fileNode.id);
          break;
        case 'powershell':
          this.extractPowerShell(fileNode.id);
          break;
        case 'protobuf':
          this.extractProtobuf(fileNode.id);
          break;
      }
    } catch (error) {
      this.errors.push({
        message: `Lightweight extraction error: ${error instanceof Error ? error.message : String(error)}`,
        filePath: this.filePath,
        severity: 'error',
        code: 'parse_error',
      });
    }

    return {
      nodes: this.nodes,
      edges: this.edges,
      unresolvedReferences: this.unresolvedReferences,
      errors: this.errors,
      durationMs: Date.now() - startTime,
    };
  }

  private createFileNode(): Node {
    const lines = this.source.split('\n');
    const id = generateNodeId(this.filePath, 'file', this.filePath, 1);
    const fileName = this.filePath.split(/[\\/]/).pop() || this.filePath;

    const fileNode: Node = {
      id,
      kind: 'file',
      name: fileName,
      qualifiedName: this.filePath,
      filePath: this.filePath,
      language: this.language,
      startLine: 1,
      endLine: lines.length,
      startColumn: 0,
      endColumn: lines[lines.length - 1]?.length || 0,
      updatedAt: Date.now(),
    };

    this.nodes.push(fileNode);
    return fileNode;
  }

  private addSymbol(fileNodeId: string, symbol: LightweightSymbol): string {
    const nodeId = generateNodeId(this.filePath, symbol.kind, symbol.name, symbol.line);
    const node: Node = {
      id: nodeId,
      kind: symbol.kind,
      name: symbol.name,
      qualifiedName: `${this.filePath}::${symbol.name}`,
      filePath: this.filePath,
      language: this.language,
      signature: symbol.signature,
      startLine: symbol.line,
      endLine: symbol.line,
      startColumn: symbol.column,
      endColumn: symbol.column + symbol.name.length,
      updatedAt: Date.now(),
    };

    this.nodes.push(node);
    this.edges.push({ source: fileNodeId, target: nodeId, kind: 'contains' });
    return nodeId;
  }

  private addImport(fileNodeId: string, name: string, line: number, column: number, signature?: string): void {
    const importId = this.addSymbol(fileNodeId, {
      kind: 'import',
      name,
      line,
      column,
      signature,
    });
    this.unresolvedReferences.push({
      fromNodeId: importId,
      referenceName: name,
      referenceKind: 'imports',
      line,
      column,
      filePath: this.filePath,
      language: this.language,
    });
  }

  private extractQml(fileNodeId: string): void {
    this.forEachLine((line, lineNumber) => {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('//')) return;

      const importMatch = line.match(/^\s*import\s+([A-Za-z_][\w.]*)/);
      if (importMatch) {
        this.addImport(fileNodeId, importMatch[1]!, lineNumber, line.indexOf(importMatch[1]!), trimmed);
        return;
      }

      const propertyMatch = line.match(/^\s*(?:readonly\s+)?property\s+(?:alias|var|[A-Za-z_][\w.]*)\s+([A-Za-z_]\w*)/);
      if (propertyMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'property',
          name: propertyMatch[1]!,
          line: lineNumber,
          column: line.indexOf(propertyMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const idMatch = line.match(/^\s*id\s*:\s*([A-Za-z_]\w*)/);
      if (idMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'variable',
          name: idMatch[1]!,
          line: lineNumber,
          column: line.indexOf(idMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const functionMatch = line.match(/^\s*function\s+([A-Za-z_]\w*)\s*\(/);
      if (functionMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'function',
          name: functionMatch[1]!,
          line: lineNumber,
          column: line.indexOf(functionMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const signalMatch = line.match(/^\s*signal\s+([A-Za-z_]\w*)\s*\(/);
      if (signalMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'function',
          name: signalMatch[1]!,
          line: lineNumber,
          column: line.indexOf(signalMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const handlerMatch = line.match(/^\s*(on[A-Z]\w*)\s*:/);
      if (handlerMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'method',
          name: handlerMatch[1]!,
          line: lineNumber,
          column: line.indexOf(handlerMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const componentMatch = line.match(/^\s*([A-Z][A-Za-z0-9_]*)\s*\{/);
      if (componentMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'component',
          name: componentMatch[1]!,
          line: lineNumber,
          column: line.indexOf(componentMatch[1]!),
          signature: trimmed,
        });
      }
    });
  }

  private extractPowerShell(fileNodeId: string): void {
    this.forEachLine((line, lineNumber) => {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('#')) return;

      const usingMatch = line.match(/^\s*using\s+module\s+['"]?([^'"]+)['"]?/i);
      if (usingMatch) {
        this.addImport(fileNodeId, usingMatch[1]!, lineNumber, line.indexOf(usingMatch[1]!), trimmed);
        return;
      }

      const importMatch = line.match(/^\s*Import-Module\s+['"]?([^'"\s)]+)['"]?/i);
      if (importMatch) {
        this.addImport(fileNodeId, importMatch[1]!, lineNumber, line.indexOf(importMatch[1]!), trimmed);
        return;
      }

      const dotSourceMatch = line.match(/^\s*\.\s+['"]?([^'"]+\.ps1)['"]?/i);
      if (dotSourceMatch) {
        this.addImport(fileNodeId, dotSourceMatch[1]!, lineNumber, line.indexOf(dotSourceMatch[1]!), trimmed);
        return;
      }

      const functionMatch = line.match(/^\s*function\s+(?:global:|script:|local:|private:)?([A-Za-z_][\w.-]*)/i);
      if (functionMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'function',
          name: functionMatch[1]!,
          line: lineNumber,
          column: line.indexOf(functionMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const classMatch = line.match(/^\s*class\s+([A-Za-z_]\w*)/i);
      if (classMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'class',
          name: classMatch[1]!,
          line: lineNumber,
          column: line.indexOf(classMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const enumMatch = line.match(/^\s*enum\s+([A-Za-z_]\w*)/i);
      if (enumMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'enum',
          name: enumMatch[1]!,
          line: lineNumber,
          column: line.indexOf(enumMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const variableMatch = line.match(/^\s*\$([A-Za-z_]\w*)\s*=/);
      if (variableMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'variable',
          name: variableMatch[1]!,
          line: lineNumber,
          column: line.indexOf(variableMatch[1]!),
          signature: trimmed,
        });
      }
    });
  }

  private extractProtobuf(fileNodeId: string): void {
    this.forEachLine((line, lineNumber) => {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('//')) return;

      const importMatch = line.match(/^\s*import\s+(?:public\s+|weak\s+)?["']([^"']+)["']\s*;/);
      if (importMatch) {
        this.addImport(fileNodeId, importMatch[1]!, lineNumber, line.indexOf(importMatch[1]!), trimmed);
        return;
      }

      const packageMatch = line.match(/^\s*package\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*;/);
      if (packageMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'namespace',
          name: packageMatch[1]!,
          line: lineNumber,
          column: line.indexOf(packageMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const messageMatch = line.match(/^\s*message\s+([A-Za-z_]\w*)/);
      if (messageMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'struct',
          name: messageMatch[1]!,
          line: lineNumber,
          column: line.indexOf(messageMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const serviceMatch = line.match(/^\s*service\s+([A-Za-z_]\w*)/);
      if (serviceMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'interface',
          name: serviceMatch[1]!,
          line: lineNumber,
          column: line.indexOf(serviceMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const enumMatch = line.match(/^\s*enum\s+([A-Za-z_]\w*)/);
      if (enumMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'enum',
          name: enumMatch[1]!,
          line: lineNumber,
          column: line.indexOf(enumMatch[1]!),
          signature: trimmed,
        });
        return;
      }

      const rpcMatch = line.match(/^\s*rpc\s+([A-Za-z_]\w*)\s*\(/);
      if (rpcMatch) {
        this.addSymbol(fileNodeId, {
          kind: 'method',
          name: rpcMatch[1]!,
          line: lineNumber,
          column: line.indexOf(rpcMatch[1]!),
          signature: trimmed,
        });
      }
    });
  }

  private forEachLine(callback: (line: string, lineNumber: number) => void): void {
    const lines = this.source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      callback(lines[i]!, i + 1);
    }
  }
}
