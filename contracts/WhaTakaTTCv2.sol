// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/*
 * WhaTakaTTCv2 — token WTK con suministro fijo y minería sostenible
 * -----------------------------------------------------------------
 * Contrato autocontenido: es a la vez el ERC-20 de WTK y el sistema que paga
 * las recompensas de minería.
 *
 * SUMINISTRO FIJO (lo que cambia respecto a la v1)
 *   Todo el WTK se acuña en el constructor y va al fondo de minería. No existe
 *   ninguna función que aumente `totalSupply`: ni `mint`, ni tope anual, ni
 *   reposición automática. «Suministro congelado» deja de ser una promesa y
 *   pasa a ser una propiedad del bytecode: solo `burn` lo reduce.
 *
 *   1. HALVING (escasez). La recompensa por punto de score se parte por la
 *      mitad cada `halvingInterval` segundos, igual que Bitcoin. Así cada vez
 *      hacen falta más nodos y más tiempo para repartir la misma cantidad.
 *
 *   2. FONDO FINITO. Las recompensas salen del fondo creado en el despliegue.
 *      Si se agota, los reclamos revierten; nadie puede rellenarlo acuñando.
 *
 *   3. ECONOMÍA CIRCULAR (sostenibilidad). Las comisiones que la app recolecta
 *      por servicios especiales vuelven al fondo de minería con
 *      `recycleFees`. Ese dinero no se acuña, así que repone el fondo sin
 *      tocar el suministro.
 *
 * MODELO DE CONFIANZA (IMPORTANTE)
 *   `claimMiningReward` NO se fía de las unidades que envía quien llama. Si lo
 *   hiciera, cualquiera podría reclamar con relayUnits = 1e9 y vaciar el fondo.
 *   Cada reclamo exige un "vale" firmado fuera de la cadena por `reportSigner`
 *   (la clave del backend que ya verifica los reportes ECDSA en el relé). El
 *   contrato recalcula el hash, recupera al firmante con ecrecover y solo paga
 *   si coincide. El vale va atado a la cadena, al contrato, al usuario y a una
 *   fecha límite, así que no se puede reutilizar ni adelantar.
 *
 *   El contrato calcula el IMPORTE (aplicando el halving vigente); el backend
 *   solo certifica las unidades. Así el backend no necesita conocer la época.
 */

/// @notice Interfaz ERC-20 estándar.
interface IERC20 {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
}

contract WhaTakaTTCv2 is IERC20 {
    // ─────────────────────────────────────────────────────────────
    // ERC-20
    // ─────────────────────────────────────────────────────────────

    string public constant name = "whataka coin";
    string public constant symbol = "wtk";
    uint8 public constant decimals = 18;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    // ─────────────────────────────────────────────────────────────
    // Roles
    // ─────────────────────────────────────────────────────────────

    /// @notice Dueño: ajusta parámetros y pausa. No puede acuñar.
    address public owner;

    /// @notice Dueño propuesto: tiene que aceptar el traspaso (dos pasos).
    address public pendingOwner;

    /// @notice Backend autorizado a firmar vales de minería.
    address public reportSigner;

    // ─────────────────────────────────────────────────────────────
    // Emisión y halving
    // ─────────────────────────────────────────────────────────────

    /// @notice Momento del despliegue: origen de las épocas.
    uint256 public immutable startTime;

    /// @notice Duración de una época (segundos). Cada época parte la recompensa.
    uint256 public halvingInterval;

    /// @notice WTK (en wei) por punto de score durante la época 0.
    ///         `rewardFactor` se va dividiendo por 2 en cada halving.
    uint256 public rewardFactor;

    /// @notice Suelo de `rewardFactor` para que la minería no llegue nunca a cero.
    uint256 public minRewardFactor;

    /// @notice Un año: duración por defecto de una época.
    uint256 public constant YEAR = 365 days;

    // ─────────────────────────────────────────────────────────────
    // Minería
    // ─────────────────────────────────────────────────────────────

    uint256 public relayWeight = 5;
    uint256 public storeWeight = 8;
    uint256 public uptimeWeight = 1;
    uint256 public callWeight = 10;
    uint256 public reputationWeight = 3;

    /// @notice Tope por unidad, para que la aritmética nunca desborde.
    uint256 public constant MAX_UNITS = 1e9;

    /// @notice Tope de pago por reporte (0 = sin tope). Frena errores del backend.
    uint256 public maxRewardPerReport = 1_000_000e18;

    /// @notice reportHash ya pagado. Corta el doble gasto.
    mapping(bytes32 => bool) public processedReports;

    /// @notice Emergencia: detiene los reclamos.
    bool public paused;

    // ─────────────────────────────────────────────────────────────
    // Eventos
    // ─────────────────────────────────────────────────────────────

    event FeesRecycled(address indexed from, uint256 amount);

    /// @notice Parte del suministro que nace fuera del fondo de minería.
    event LiquidityReserve(address indexed to, uint256 amount);
    event RewardPaid(address indexed user, uint256 amount, bytes32 reportHash);
    event ReportSignerUpdated(address indexed previousSigner, address indexed newSigner);
    event WeightsUpdated(uint256 relay, uint256 store, uint256 uptime, uint256 call, uint256 reputation);
    event HalvingIntervalUpdated(uint256 previousInterval, uint256 newInterval);
    event RewardFactorUpdated(uint256 previousFactor, uint256 newFactor);
    event MinRewardFactorUpdated(uint256 previousFactor, uint256 newFactor);
    event MaxRewardUpdated(uint256 previousMax, uint256 newMax);
    event PausedUpdated(bool isPaused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event TokensBurned(address indexed from, uint256 amount);

    /// @dev Semieje del orden de secp256k1, para descartar firmas maleables.
    uint256 private constant _SECP256K1_HALF_N =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    modifier onlyOwner() {
        require(msg.sender == owner, "No autorizado");
        _;
    }

    /// @param _reportSigner    Dirección del backend que firma los vales.
    /// @param _initialSupply   Suministro total (wei). No se puede volver a
    ///                         acuñar nunca.
    /// @param _liquidityReserve Parte del suministro que nace en la cartera del
    ///                         despliegue, para dar liquidez en un intercambio.
    ///                         Es la única porción que no va al fondo de minería.
    /// @param _halvingInterval Segundos por época. 0 → un año.
    /// @param _rewardFactor    WTK por punto en la época 0 (wei). 0 → 1e15.
    constructor(
        address _reportSigner,
        uint256 _initialSupply,
        uint256 _liquidityReserve,
        uint256 _halvingInterval,
        uint256 _rewardFactor
    ) {
        require(_reportSigner != address(0), "firmante cero");
        require(_initialSupply > 0, "suministro cero");
        require(_liquidityReserve < _initialSupply, "reserva no deja fondo");

        owner = msg.sender;
        reportSigner = _reportSigner;

        startTime = block.timestamp;
        halvingInterval = _halvingInterval == 0 ? YEAR : _halvingInterval;
        rewardFactor = _rewardFactor == 0 ? 1e15 : _rewardFactor;
        minRewardFactor = 1;

        // Única acuñación de la vida del contrato: el suministro completo.
        if (_liquidityReserve > 0) {
            _mint(msg.sender, _liquidityReserve);
            emit LiquidityReserve(msg.sender, _liquidityReserve);
        }
        _mint(address(this), _initialSupply - _liquidityReserve);
    }

    // ─────────────────────────────────────────────────────────────
    // Emisión: halving y épocas
    // ─────────────────────────────────────────────────────────────

    /// @notice Época actual. Empieza en 0 y sube una vez por `halvingInterval`.
    function currentEpoch() public view returns (uint256) {
        if (halvingInterval == 0) return 0;
        return (block.timestamp - startTime) / halvingInterval;
    }

    /// @notice Recompensa (wei WTK por punto de score) vigente en una época.
    ///         Es `rewardFactor >> epoch`, con suelo `minRewardFactor`.
    function rewardFactorAt(uint256 epoch) public view returns (uint256) {
        if (epoch >= 256) return minRewardFactor;
        uint256 factor = rewardFactor >> epoch; // un halving por época
        return factor < minRewardFactor ? minRewardFactor : factor;
    }

    /// @notice Recompensa vigente por punto de score (época actual).
    function currentRewardFactor() public view returns (uint256) {
        return rewardFactorAt(currentEpoch());
    }

    /// @notice Cuándo ocurrirá el próximo halving (segundos epoch).
    function nextHalvingTime() public view returns (uint256) {
        if (halvingInterval == 0) return type(uint256).max;
        return startTime + (currentEpoch() + 1) * halvingInterval;
    }

    // ─────────────────────────────────────────────────────────────
    // Puntuación y recompensa
    // ─────────────────────────────────────────────────────────────

    /// @notice Puntuación total: cada unidad multiplicada por su peso.
    function scoreOf(
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits
    ) public view returns (uint256) {
        return relayUnits * relayWeight
            + storeUnits * storeWeight
            + uptimeUnits * uptimeWeight
            + callUnits * callWeight
            + reputationUnits * reputationWeight;
    }

    /// @notice WTK (en wei) que corresponden a esas unidades HOY, ya con el
    ///         halving aplicado.
    function rewardFor(
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits
    ) public view returns (uint256) {
        uint256 score = scoreOf(relayUnits, storeUnits, uptimeUnits, callUnits, reputationUnits);
        return score * currentRewardFactor();
    }

    /// @notice Hash que el backend firma y el contrato verifica. Liga el vale a
    ///         esta cadena, a este contrato, al usuario y a una fecha límite.
    function voucherDigest(
        bytes32 reportHash,
        address user,
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits,
        uint256 deadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                block.chainid,
                address(this),
                user,
                reportHash,
                relayUnits,
                storeUnits,
                uptimeUnits,
                callUnits,
                reputationUnits,
                deadline
            )
        );
    }

    // ─────────────────────────────────────────────────────────────
    // Reclamo de recompensa
    // ─────────────────────────────────────────────────────────────

    /// @notice Reclama la recompensa de un reporte firmado por el backend.
    /// @param reportHash      Identificador único del reporte (corta el doble pago).
    /// @param relayUnits      Unidades de relay acumuladas.
    /// @param storeUnits      Unidades de almacenamiento acumuladas.
    /// @param uptimeUnits     Unidades de uptime acumuladas.
    /// @param callUnits       Unidades de llamadas acumuladas.
    /// @param reputationUnits Unidades de reputación acumuladas.
    /// @param deadline        Fecha (segundos epoch) hasta la que vale la firma.
    /// @param signature       Firma del backend (r || s || v) sobre `voucherDigest`.
    function claimMiningReward(
        bytes32 reportHash,
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits,
        uint256 deadline,
        bytes calldata signature
    ) external {
        require(!paused, "Contrato pausado");
        require(block.timestamp <= deadline, "Vale expirado");
        require(!processedReports[reportHash], "Reporte ya procesado");

        // Cota de cordura: evita valores absurdos y cualquier desbordamiento.
        require(
            relayUnits <= MAX_UNITS
                && storeUnits <= MAX_UNITS
                && uptimeUnits <= MAX_UNITS
                && callUnits <= MAX_UNITS
                && reputationUnits <= MAX_UNITS,
            "Unidades fuera de rango"
        );

        // Solo pagamos si el vale lo firmó el backend para ESTE usuario.
        bytes32 digest = voucherDigest(
            reportHash,
            msg.sender,
            relayUnits,
            storeUnits,
            uptimeUnits,
            callUnits,
            reputationUnits,
            deadline
        );
        require(_recover(digest, signature) == reportSigner, "Firma del oraculo invalida");

        uint256 rewardAmount = rewardFor(relayUnits, storeUnits, uptimeUnits, callUnits, reputationUnits);
        require(rewardAmount > 0, "Recompensa cero");
        if (maxRewardPerReport != 0) {
            require(rewardAmount <= maxRewardPerReport, "Recompensa por encima del tope");
        }

        // Efecto antes de la transferencia (checks-effects-interactions).
        processedReports[reportHash] = true;

        _payout(msg.sender, rewardAmount);

        emit RewardPaid(msg.sender, rewardAmount, reportHash);
    }

    /// @dev Paga desde el fondo. No hay acuñación de rescate: si el fondo no
    ///      alcanza, el reclamo revierte y no se crea WTK nuevo.
    function _payout(address user, uint256 amount) internal {
        require(balanceOf[address(this)] >= amount, "Fondo de mineria insuficiente");
        _transfer(address(this), user, amount);
    }

    // ─────────────────────────────────────────────────────────────
    // Fondo de minería y economía circular
    // ─────────────────────────────────────────────────────────────

    /// @notice Recarga el fondo de minería con comisiones ya existentes (no se
    ///         acuña nada). Quien llama debe haber aprobado antes esta cantidad.
    ///         Es la pieza de economía circular: menos emisión, misma recompensa.
    function recycleFees(uint256 amount) external {
        require(amount > 0, "Cantidad cero");
        _spendAllowance(msg.sender, address(this), amount);
        _transfer(msg.sender, address(this), amount);
        emit FeesRecycled(msg.sender, amount);
    }

    /// @notice WTK disponibles en el contrato para pagar recompensas.
    function rewardPool() external view returns (uint256) {
        return balanceOf[address(this)];
    }

    // ─────────────────────────────────────────────────────────────
    // ERC-20
    // ─────────────────────────────────────────────────────────────

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        _spendAllowance(from, msg.sender, amount);
        _transfer(from, to, amount);
        return true;
    }

    function _spendAllowance(address from, address spender, uint256 amount) internal {
        uint256 allowed = allowance[from][spender];
        require(allowed >= amount, "Permiso insuficiente");
        if (allowed != type(uint256).max) {
            allowance[from][spender] = allowed - amount;
        }
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "destino cero");
        uint256 balance = balanceOf[from];
        require(balance >= amount, "Saldo insuficiente");
        unchecked {
            balanceOf[from] = balance - amount;
        }
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }

    /// @notice Quema WTK propios. Reduce `totalSupply` de forma permanente.
    ///         Es la pieza deflacionaria: la app compra WTK con sus ingresos
    ///         (suscripciones, publicidad) y los quema para presionar el precio.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @notice Quema WTK de otro, gastando el permiso concedido.
    ///         Permite que un proceso de la app queme con la aprobación previa.
    function burnFrom(address from, uint256 amount) external {
        _spendAllowance(from, msg.sender, amount);
        _burn(from, amount);
    }

    function _mint(address to, uint256 amount) internal {
        require(to != address(0), "destino cero");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function _burn(address from, uint256 amount) internal {
        require(amount > 0, "Cantidad cero");
        uint256 balance = balanceOf[from];
        require(balance >= amount, "Saldo insuficiente");
        unchecked {
            balanceOf[from] = balance - amount;
        }
        totalSupply -= amount;
        emit Transfer(from, address(0), amount);
        emit TokensBurned(from, amount);
    }

    // ─────────────────────────────────────────────────────────────
    // Administración (solo el dueño)
    // ─────────────────────────────────────────────────────────────

    function setReportSigner(address newSigner) external onlyOwner {
        require(newSigner != address(0), "firmante cero");
        emit ReportSignerUpdated(reportSigner, newSigner);
        reportSigner = newSigner;
    }

    function setWeights(
        uint256 relay,
        uint256 store,
        uint256 uptime,
        uint256 call,
        uint256 reputation
    ) external onlyOwner {
        relayWeight = relay;
        storeWeight = store;
        uptimeWeight = uptime;
        callWeight = call;
        reputationWeight = reputation;
        emit WeightsUpdated(relay, store, uptime, call, reputation);
    }

    function setHalvingInterval(uint256 newInterval) external onlyOwner {
        require(newInterval > 0, "Intervalo cero");
        emit HalvingIntervalUpdated(halvingInterval, newInterval);
        halvingInterval = newInterval;
    }

    function setRewardFactor(uint256 newFactor) external onlyOwner {
        require(newFactor > 0, "Factor cero");
        emit RewardFactorUpdated(rewardFactor, newFactor);
        rewardFactor = newFactor;
    }

    function setMinRewardFactor(uint256 newFactor) external onlyOwner {
        emit MinRewardFactorUpdated(minRewardFactor, newFactor);
        minRewardFactor = newFactor;
    }

    function setMaxRewardPerReport(uint256 newMax) external onlyOwner {
        emit MaxRewardUpdated(maxRewardPerReport, newMax);
        maxRewardPerReport = newMax;
    }

    function setPaused(bool isPaused) external onlyOwner {
        paused = isPaused;
        emit PausedUpdated(isPaused);
    }

    /// @notice Propone un nuevo dueño. No toma efecto hasta que lo acepta.
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "dueno cero");
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    /// @notice Acepta el traspaso. Solo puede llamarlo el propuesto.
    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "no es el propuesto");
        emit OwnershipTransferred(owner, pendingOwner);
        owner = pendingOwner;
        pendingOwner = address(0);
    }

    // ─────────────────────────────────────────────────────────────
    // Firma
    // ─────────────────────────────────────────────────────────────

    /// @dev Recupera el firmante y descarta firmas maleables (s alto, v raro).
    ///      Aplica el prefijo EIP-191 para que la firma sea la estándar de
    ///      personal_sign / signMessage (la que produce ethers.signMessage).
    function _recover(bytes32 digest, bytes calldata signature) internal pure returns (address) {
        if (signature.length != 65) return address(0);

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }

        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > _SECP256K1_HALF_N) return address(0);

        bytes32 ethSigned = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
        return ecrecover(ethSigned, v, r, s);
    }
}
