import { describe, expect, it } from 'vitest';
import { extractFromSource } from '../src/extraction';
import {
  detectLanguage,
  getSupportedLanguages,
  isLanguageSupported,
  isSourceFile,
} from '../src/extraction/grammars';

describe('Lightweight language extraction', () => {
  it('detects QML, PowerShell, and protobuf files as supported source files', () => {
    expect(detectLanguage('Main.qml')).toBe('qml');
    expect(detectLanguage('scripts/start.ps1')).toBe('powershell');
    expect(detectLanguage('scripts/lib.psm1')).toBe('powershell');
    expect(detectLanguage('config/module.psd1')).toBe('powershell');
    expect(detectLanguage('proto/cctv.proto')).toBe('protobuf');

    expect(isSourceFile('Main.qml')).toBe(true);
    expect(isSourceFile('scripts/start.ps1')).toBe(true);
    expect(isSourceFile('proto/cctv.proto')).toBe(true);

    expect(isLanguageSupported('qml')).toBe(true);
    expect(isLanguageSupported('powershell')).toBe(true);
    expect(isLanguageSupported('protobuf')).toBe(true);

    expect(getSupportedLanguages()).toContain('qml');
    expect(getSupportedLanguages()).toContain('powershell');
    expect(getSupportedLanguages()).toContain('protobuf');
  });

  it('extracts searchable QML component structure', () => {
    const result = extractFromSource(
      'services/viewer-cpp/qml/Main.qml',
      `
import QtQuick
Item {
  id: root
  property string cameraId: "camera_fixture_01"
  signal clipOpened(string clipId)
  function focusTile(index) {
    streamGridModel.focusedTileIndex = index
  }
  onVisibleChanged: refresh()
  VideoTileItem {
    id: primaryTile
  }
}
`
    );

    const names = result.nodes.map((node) => `${node.kind}:${node.name}`);
    expect(names).toContain('file:Main.qml');
    expect(names).toContain('import:QtQuick');
    expect(names).toContain('component:Item');
    expect(names).toContain('variable:root');
    expect(names).toContain('property:cameraId');
    expect(names).toContain('function:clipOpened');
    expect(names).toContain('function:focusTile');
    expect(names).toContain('method:onVisibleChanged');
    expect(names).toContain('component:VideoTileItem');
    expect(names).toContain('variable:primaryTile');
  });

  it('extracts searchable PowerShell script symbols', () => {
    const result = extractFromSource(
      'scripts/dev/start-full-stack.ps1',
      `
using module './lib/runtime.psm1'
Import-Module Pester
. ./shared.ps1
function Start-FullStack {
  $ChannelCount = 16
}
class RuntimeSettings {}
enum RuntimeMode { Live }
`
    );

    const names = result.nodes.map((node) => `${node.kind}:${node.name}`);
    expect(names).toContain('file:start-full-stack.ps1');
    expect(names).toContain("import:./lib/runtime.psm1");
    expect(names).toContain('import:Pester');
    expect(names).toContain('import:./shared.ps1');
    expect(names).toContain('function:Start-FullStack');
    expect(names).toContain('variable:ChannelCount');
    expect(names).toContain('class:RuntimeSettings');
    expect(names).toContain('enum:RuntimeMode');
  });

  it('extracts searchable protobuf contracts', () => {
    const result = extractFromSource(
      'proto/cctv/v1/cctv.proto',
      `
syntax = "proto3";
package cctv.v1;
import "google/protobuf/timestamp.proto";
message ClipIntent {
  string intent_id = 1;
}
enum ClipIntentState {
  CLIP_INTENT_STATE_UNSPECIFIED = 0;
}
service CctvService {
  rpc CreateClip(ClipIntent) returns (ClipIntent);
}
`
    );

    const names = result.nodes.map((node) => `${node.kind}:${node.name}`);
    expect(names).toContain('file:cctv.proto');
    expect(names).toContain('namespace:cctv.v1');
    expect(names).toContain('import:google/protobuf/timestamp.proto');
    expect(names).toContain('struct:ClipIntent');
    expect(names).toContain('enum:ClipIntentState');
    expect(names).toContain('interface:CctvService');
    expect(names).toContain('method:CreateClip');
  });
});
