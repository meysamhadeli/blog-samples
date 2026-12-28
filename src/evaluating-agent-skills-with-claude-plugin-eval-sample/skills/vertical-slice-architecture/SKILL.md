---
name: vertical-slice-architecture
description: Apply Vertical Slice Architecture rules to .NET features. Use when adding or changing a feature, endpoint, command, or query in a .NET service, or when asked where new feature code should live.
---

# Vertical Slice Architecture (.NET)

Organize code by feature (a vertical slice), not by technical layer.
Each slice owns its request, handler, and endpoint.

## Rules

1. Every feature lives in its own folder: `<Module>/<Entity>/Features/<Action><Entity>/v1/`.
   Examples: `Catalog/Product/Features/CreateProduct/v1/` and `Catalog/Product/Features/GetProduct/v1/`.
   Use the plain action and entity name. Do not add qualifiers such as `ById` or `All` to the folder name.
2. Each slice contains exactly two files:
   - `<Action><Entity>Command.cs` (or `...Query.cs` for reads): a `record` that implements `IRequest<TResponse>` from MediatR, plus its handler class `<Action><Entity>Handler` that implements `IRequestHandler<,>`.
   - `<Action><Entity>Endpoint.cs`: a Minimal API endpoint that sends the request through `IMediator`. It holds no business logic.
3. Use MediatR for all handler dispatch. Do not call handlers directly from endpoints.
4. Do not create shared layer folders such as `Services/`, `Repositories/`, or `Controllers/` for feature logic. Do not create `I<Entity>Service` interfaces for a single slice.
5. Slices must not reference each other. Shared code goes only in `Shared/`.
6. On a breaking change, copy the slice to `v2/` and leave `v1/` unchanged.

## Output

When asked to add a feature, write the slice files under the path from rule 1 in the workspace. Use the file names from rule 2. Do not write any other files.
