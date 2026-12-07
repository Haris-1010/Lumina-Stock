#!/bin/bash
# Lumina Stock: gives the store owner a NEW temporary password. Nothing else is changed.
#   sudo bash reset-admin-password.sh
exec bash "$(dirname "$(readlink -f "$0")")/install.sh" --reset-admin-password
