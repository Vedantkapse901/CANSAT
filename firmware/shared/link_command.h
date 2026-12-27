// Restart command, receiver -> transmitter. Copied into both sketch folders.
// Signed with a shared key (link_key.h). The command names the transmitter's current boot,
// so a recorded command is useless once the transmitter has restarted.
#pragma once
#include <stdint.h>
#include <string.h>
#include "mbedtls/md.h"
#if __has_include("link_key.h")
#include "link_key.h"
#else
#define LINK_KEY ""  // no key: remote restart of the transmitter is switched off
#endif

#define LINK_CMD_MAGIC 0x524C
#define LINK_CMD_REBOOT 1

struct __attribute__((packed)) LinkCommand {
  uint16_t magic;
  uint8_t version, type;
  uint16_t tx_id;
  uint32_t boot_id;
  uint8_t mac[8];  // first 8 bytes of HMAC-SHA256 over everything above
};

inline bool linkSign(const LinkCommand &c, uint8_t out[8]) {
  if (strlen(LINK_KEY) < 16) return false;
  uint8_t full[32];
  if (mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t *)LINK_KEY, strlen(LINK_KEY),
                      (const uint8_t *)&c, sizeof(c) - sizeof(c.mac), full) != 0) return false;
  memcpy(out, full, 8);
  return true;
}
