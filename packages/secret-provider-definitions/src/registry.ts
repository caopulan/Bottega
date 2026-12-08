import { makeSecretProviderDefinitionRegistry } from "@renaissancemind/secret-provider-core/shared/definition";
import * as OnePassword from "@renaissancemind/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
