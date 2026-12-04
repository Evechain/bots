export interface VoiceCallRequest {
  ownerId: string;
  message: string;
  voiceProfileId?: string;
}
export interface VoiceMessageRequest {
  ownerId: string;
  text: string;
  voiceProfileId?: string;
}
export interface MessageReactionRequest {
  conversationId: string;
  messageId: string;
  reaction: string;
}
export interface OutboundMessageRequest {
  ownerId: string;
  conversationId: string;
  text: string;
}

export interface DeviceCommunicationAdapter {
  requestPhoneCall(input: VoiceCallRequest): Promise<{ accepted: boolean; providerCallId?: string }>;
  sendVoiceMessage(input: VoiceMessageRequest): Promise<{ sent: boolean; messageId?: string }>;
  sendMessage(input: OutboundMessageRequest): Promise<{ sent: boolean; messageId?: string }>;
  reactToMessage(input: MessageReactionRequest): Promise<{ applied: boolean }>;
  notifyOwner(input: { ownerId: string; title: string; body: string }): Promise<{ delivered: boolean }>;
}

/**
 * The OS/app integration implements this interface. The adapter must obtain platform
 * permission, surface owner approval where required, and never fabricate delivery success.
 */
export class UnavailableCommunicationAdapter implements DeviceCommunicationAdapter {
  async requestPhoneCall(): Promise<{ accepted: boolean }> {
    throw new Error("No phone-call provider is configured by the host application");
  }
  async sendVoiceMessage(): Promise<{ sent: boolean }> {
    throw new Error("No voice-message provider is configured by the host application");
  }
  async sendMessage(): Promise<{ sent: boolean }> {
    throw new Error("No messaging provider is configured by the host application");
  }
  async reactToMessage(): Promise<{ applied: boolean }> {
    throw new Error("No message provider is configured by the host application");
  }
  async notifyOwner(): Promise<{ delivered: boolean }> {
    throw new Error("No notification provider is configured by the host application");
  }
}
