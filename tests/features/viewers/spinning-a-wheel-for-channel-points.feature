Feature: Spinning a wheel for channel points

  Background:
    Given "Wheel" is in the layout on air
    And the channel reward "Spin the wheel" spins the wheel "Forfeits" for 2000 points

  @core @58/channel-point-reward @viewers/wheel-every-paid-spin @viewers/wheel-spin-not-replayed
  Scenario: Everybody who pays gets a spin
    Given chance picks "No armour" for "Forfeits"
    When Kettle_Kat redeems "Hydrate"
    Then Activity says "Kettle_Kat redeemed Hydrate"
    And the wheel "Forfeits" doesn't spin
    When Kettle_Kat redeems "Spin the wheel"
    Then on stream, "Wheel" has:
      | what | is         |
      | Who  | Kettle_Kat |
    When the wheel "Forfeits" lands on "No armour"
    Then Activity says "Kettle_Kat spun Forfeits: No armour"
    When 7 people redeem "Spin the wheel"
    And 2 minutes pass
    Then the wheel "Forfeits" spins 8 times
    And each of them is named on stream once
    And I can't press "Replay" on "Kettle_Kat redeemed Spin the wheel"

  @core @viewers/wheel-paid-spin-refused @viewers/wheel-points-back
  Scenario Outline: A paid spin that can't happen, and the points it cost
    Given "Spin the wheel" was made "<made>"
    And <state>
    When Kettle_Kat redeems "Spin the wheel"
    Then Activity has:
      | line                                                               |
      | Kettle_Kat's "Spin the wheel" didn't spin Forfeits. <why> <points> |
    And on Twitch, Kettle_Kat's "Spin the wheel" is "<back>"

    Examples:
      | made                 | state                                   | why                                   | points                                                                             | back     |
      | in ShowSteward       | the wheel "Forfeits" is off             | It is switched off.                   | Their 2,000 points were given back.                                                | refunded |
      | in ShowSteward       | every choice on "Forfeits" is off       | Every choice has been taken off.      | Their 2,000 points were given back.                                                | refunded |
      | in ShowSteward       | 50 paid spins of "Forfeits" are waiting | It already had 50 paid spins waiting. | Their 2,000 points were given back.                                                | refunded |
      | on Twitch's own page | the wheel "Forfeits" is off             | It is switched off.                   | ShowSteward can only give points back for rewards it made, so refund it on Twitch. | waiting  |
      | to be done at once   | the wheel "Forfeits" is off             | It is switched off.                   | Twitch had already marked it as done, so the points can't be given back.           | done     |

  @core @viewers/wheel-refund-refused @viewers/wheel-pretend-redeem
  Scenario: Twitch won't give the points back, and a test asks for none
    Given the wheel "Forfeits" is off
    When I test the channel reward "Spin the wheel"
    Then nothing is sent to Twitch
    When Twitch refuses, as "The points can't go back now"
    And Kettle_Kat redeems "Spin the wheel"
    Then Activity says "The points weren't given back: Twitch did not accept it: The points can't go back now"
    And on Twitch, Kettle_Kat's "Spin the wheel" is "waiting"

  @core @viewers/wheel-panic-points-back
  Scenario: The panic button gives back the points of spins that never landed
    When Kettle_Kat redeems "Spin the wheel"
    And Rookwood redeems "Spin the wheel"
    And I set off panic
    Then on Twitch, Kettle_Kat's "Spin the wheel" is "refunded"
    And on Twitch, Rookwood's "Spin the wheel" is "refunded"
    And Activity has these, in any order:
      | line                                                                                                                     |
      | Kettle_Kat's "Spin the wheel" didn't spin Forfeits. It was stopped before it landed. Their 2,000 points were given back. |
      | Rookwood's "Spin the wheel" didn't spin Forfeits. Stopped by the panic button. Their 2,000 points were given back.       |

  @core @viewers/wheel-closing-points-back
  Scenario: Closing ShowSteward gives back the points of spins still waiting
    Given alerts are held
    When Kettle_Kat redeems "Spin the wheel"
    And Rookwood redeems "Spin the wheel"
    And I close ShowSteward
    Then on Twitch, Kettle_Kat's "Spin the wheel" is "refunded"
    And on Twitch, Rookwood's "Spin the wheel" is "refunded"

  @core @viewers/wheel-crash-points-back @viewers/wheel-points-twitch-away
  Scenario: After a crash the points go back once, as soon as Twitch answers
    When Kettle_Kat redeems "Spin the wheel"
    And ShowSteward crashes
    And I start ShowSteward
    Then on Twitch, Kettle_Kat's "Spin the wheel" is "refunded"
    And Activity says "ShowSteward stopped before it landed."
    When Rookwood redeems "Spin the wheel"
    And ShowSteward crashes
    And Twitch can't be reached
    And I start ShowSteward
    Then on Twitch, Rookwood's "Spin the wheel" is "waiting"
    When Twitch answers again
    And 1 minute passes
    Then on Twitch, Rookwood's "Spin the wheel" is "refunded"
    When ShowSteward restarts
    Then nothing is sent to Twitch

  @core @viewers/wheel-points-other-channel
  Scenario: Points owed on another channel wait for it
    When Kettle_Kat redeems "Spin the wheel"
    And ShowSteward crashes
    And I start ShowSteward signed in to Twitch as "OtherStreamer"
    And 6 minutes pass
    Then on Twitch, Kettle_Kat's "Spin the wheel" is "waiting"
    When I sign in to Twitch as "MyChannel"
    And 1 minute passes
    Then on Twitch, Kettle_Kat's "Spin the wheel" is "refunded"
