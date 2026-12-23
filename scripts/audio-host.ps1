$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace FirePanel {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, uint mask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, uint context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
  }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int GetChannelCount(out uint count);
    [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid context);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid context);
    [PreserveSig] int GetMasterVolumeLevel(out float level);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint channel, float level, ref Guid context);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    [PreserveSig] int GetChannelVolumeLevel(uint channel, out float level);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  public class AudioState { public int volume; public bool muted; }
  public static class Audio {
    public static AudioState Invoke(string action) {
      IMMDeviceEnumerator enumerator = null; IMMDevice device = null; object volumeObject = null;
      try {
        enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out volumeObject));
        var volume = (IAudioEndpointVolume)volumeObject;
        float level; bool muted;
        Marshal.ThrowExceptionForHR(volume.GetMasterVolumeLevelScalar(out level));
        Marshal.ThrowExceptionForHR(volume.GetMute(out muted));
        Guid context = new Guid("61a24b86-0a36-4d43-af7d-b01323f1c47c");
        if (action == "volume-up" || action == "volume-down") {
          level = Math.Max(0, Math.Min(1, level + (action == "volume-up" ? 0.05f : -0.05f)));
          Marshal.ThrowExceptionForHR(volume.SetMasterVolumeLevelScalar(level, ref context));
        } else if (action == "mute") {
          Marshal.ThrowExceptionForHR(volume.SetMute(!muted, ref context));
        } else if (action != "state") { throw new ArgumentException("Unsupported audio action"); }
        Marshal.ThrowExceptionForHR(volume.GetMasterVolumeLevelScalar(out level));
        Marshal.ThrowExceptionForHR(volume.GetMute(out muted));
        return new AudioState { volume = (int)Math.Round(level * 100), muted = muted };
      } finally {
        if (volumeObject != null) Marshal.ReleaseComObject(volumeObject);
        if (device != null) Marshal.ReleaseComObject(device);
        if (enumerator != null) Marshal.ReleaseComObject(enumerator);
      }
    }
  }
}
'@
while ($null -ne ($taskLine = [Console]::ReadLine())) {
  $taskRequest = $null
  try {
    $taskRequest = $taskLine | ConvertFrom-Json
    if ($taskRequest.action -notin @('state','volume-up','volume-down','mute')) { throw 'Unsupported action' }
    $taskResult = [FirePanel.Audio]::Invoke([string]$taskRequest.action)
    $taskReply = @{ id = $taskRequest.id; ok = $true; state = @{ volume = $taskResult.volume; muted = $taskResult.muted } }
  } catch {
    $taskReply = @{ id = $taskRequest.id; ok = $false; error = 'Audio endpoint unavailable' }
  }
  [Console]::WriteLine(($taskReply | ConvertTo-Json -Compress -Depth 4))
}
