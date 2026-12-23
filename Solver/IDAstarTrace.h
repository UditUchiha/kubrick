#ifndef RUBIKS_CUBE_SOLVER_IDASTARTRACE_H
#define RUBIKS_CUBE_SOLVER_IDASTARTRACE_H

#include <array>
#include <vector>

class IDAstarTrace {
public:
    enum class Decision { Expanded, Solved, OverBound, SameFace, OppositeOrder };
    // Corner, first edge group, second edge group. -1 means no lookup was made.
    using Estimates = std::array<int, 3>;

    struct Node {
        int parent;
        int move;
        Decision decision;
        Estimates estimates;
    };

    struct Pass {
        int bound;
        int start;
    };

    explicit IDAstarTrace(int limit = 24000) : limit(limit) {
        nodes.reserve(limit);
    }

    void clear() {
        nodes.clear();
        passes.clear();
        truncated = false;
    }

    void startPass(int bound) {
        if (hasRoom()) passes.push_back({bound, static_cast<int>(nodes.size())});
    }

    int record(int parent, int move, Decision decision, Estimates estimates = {{-1, -1, -1}}) {
        if (!hasRoom()) return -1;
        const int id = static_cast<int>(nodes.size());
        nodes.push_back({parent, move, decision, estimates});
        return id;
    }

    bool isTruncated() const { return truncated; }
    int eventLimit() const { return limit; }
    const std::vector<Node> &getNodes() const { return nodes; }
    const std::vector<Pass> &getPasses() const { return passes; }

private:
    int limit;
    bool truncated = false;
    std::vector<Node> nodes;
    std::vector<Pass> passes;

    bool hasRoom() {
        if (static_cast<int>(nodes.size()) < limit) return true;
        truncated = true;
        return false;
    }
};

#endif
