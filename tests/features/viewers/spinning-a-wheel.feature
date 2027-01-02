Feature: Spinning a wheel, on stream and from chat

  @core @real-overlay @58/spin-on-stream-themes @viewers/wheel-hidden-until-spun @viewers/wheel-reduced-motion-on-stream
  Scenario: What viewers see of a spin, also where Windows shows less motion
    Given my computer is set to show less motion
    And I have the wheel "Forfeits"
    And chance picks "No armour" for "Forfeits"
    And "Wheel" is in the layout on air
    When my overlay opens in OBS
    Then on stream, "Wheel" isn't showing
    When I press "Spin Forfeits"
    And 2 seconds pass
    Then on stream, the wheel is turning, and doesn't say yet what it lands on
    When 3 seconds pass
    Then on stream, the wheel stands still and says "No armour"
    When 4 seconds pass
    Then on stream, "Wheel" isn't showing

  @core @58/one-spin-at-a-time @viewers/wheel-same-everywhere
  Scenario: One thing on stream at a time, and the same in every copy of my overlay
    Given "Wheel" is in the layout on air
    And my overlay is open in two places
    And I have the wheel "Forfeits"
    When Kettle_Kat follows me
    And I press "Spin Forfeits"
    Then I am told "Forfeits spins after what is playing now."
    And on stream, "Wheel" isn't showing
    When Kettle_Kat's follow alert finishes
    And 1 minute passes
    Then the wheel "Forfeits" spins 1 time
    And both copies land on the same choice
    When I press "Spin Forfeits" 2 times
    And 1 minute passes
    Then the wheel "Forfeits" spins 3 times
    And two wheels are never on stream at once

  @core @viewers/wheel-waits-while-held
  Scenario Outline: Spinning while alerts can't play
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits"
    And <state>
    When I press "Spin Forfeits"
    Then I am told "<told>"
    And nothing shows on stream

    Examples:
      | state                                           | told                                                                           |
      | alerts are held                                 | Alerts are on hold, so Forfeits spins when you let them play.                  |
      | alerts are paused                               | Alerts are paused, so Forfeits spins when you resume them.                     |
      | panic is on                                     | The panic button is holding everything, so Forfeits waits until you choose.    |
      | alerts are waiting for me to choose after panic | Alerts held by the panic button wait for you to choose, so Forfeits waits too. |

  @screen @viewers/wheel-page-says-waiting
  Scenario Outline: The wheel's page says why a spin is waiting
    Given I have the wheel "Forfeits" open
    And <state>
    When a spin of "Forfeits" is waiting
    Then the page says "1 waiting: <why>"

    Examples:
      | state             | why                                |
      | alerts are held   | alerts are on hold                 |
      | alerts are paused | alerts are paused                  |
      | panic is on       | the panic button is holding alerts |

  @core @viewers/wheel-spins-once-let-go
  Scenario: Five spins can wait, and each goes ahead once
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits"
    And alerts are held
    When I press "Spin Forfeits" 5 times
    Then the wheel "Forfeits" doesn't spin
    When I press "Spin Forfeits"
    Then I am told "Forfeits already has 5 spins waiting. Let one finish first."
    When I let alerts play again
    And 2 minutes pass
    Then the wheel "Forfeits" spins 5 times

  @core @viewers/wheel-off-ignores-chat
  Scenario: A wheel that is switched off
    Given I have the wheel "Forfeits", with:
      | what      | is    |
      | A command | !spin |
    When I turn off the wheel "Forfeits"
    And I press "Spin Forfeits"
    Then I am told "Forfeits is switched off. Switch it on in Wheels first."
    When Kettle_Kat says "!spin" in chat
    Then nothing is said in chat
    And the wheel "Forfeits" doesn't spin

  @core @58/no-wheel-in-layout @viewers/wheel-leaves-mid-spin
  Scenario: Viewers can't see the wheel, and it still has a result
    Given I have the layout "Full", with:
      | widget |
      | Wheel  |
    And the layout "Full" is on stream
    And the layout "Main" has no "Wheel"
    And I have the wheel "Forfeits", with:
      | what           | is |
      | Say it in chat | on |
    And chance picks "No armour, No sprinting" for "Forfeits"
    When I press "Spin Forfeits"
    And the layout "Main" comes on stream
    And the wheel "Forfeits" lands on "No armour"
    Then ShowSteward says "MyChannel spun the wheel: No armour!" in chat
    And Activity says "You spun Forfeits: No armour · Viewers didn't see it: the Main layout doesn't have the wheel"
    When I press "Spin Forfeits"
    Then I am told "Forfeits spins, but viewers won't see it: the Main layout doesn't have the wheel."
    When the wheel "Forfeits" lands on "No sprinting"
    Then ShowSteward says "MyChannel spun the wheel: No sprinting!" in chat
    And Activity says "You spun Forfeits: No sprinting · Viewers didn't see it: the Main layout doesn't have the wheel"

  @core @58/panic-stops-spin @viewers/panic-drops-waiting-spins
  Scenario: The panic button ends the spin and those waiting
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits", with:
      | what           | is |
      | Say it in chat | on |
    When I press "Spin Forfeits" 3 times
    And I set off panic
    Then on stream, "Wheel" isn't showing
    When Kettle_Kat follows me
    And I undo panic
    And I let alerts play again
    And 1 minute passes
    Then on stream, "Wheel" isn't showing
    And nothing is said in chat
    And Activity doesn't say "You spun Forfeits"

  @core @viewers/wheel-in-a-rehearsal
  Scenario: Spinning in a rehearsal, also as it ends
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits", with:
      | what                                    | is |
      | Say it in chat                          | on |
      | Take that choice off until you reset it | on |
    And chance picks "No armour" for "Forfeits"
    And I started a rehearsal
    When I press "Spin Forfeits"
    And the wheel "Forfeits" lands on "No armour"
    Then on stream, "Wheel" has:
      | what   | is        |
      | Result | No armour |
    And nothing is said in chat
    When I press "Spin Forfeits"
    And I end the rehearsal
    And 1 minute passes
    Then nothing is said in chat
    And the wheel "Forfeits" is as I left it

  @screen @58/wheel-command-word @viewers/wheel-reward-chosen
  Scenario: Giving a wheel its command and its reward
    Given I have the channel reward "Spin the wheel", with:
      | what | is   |
      | Cost | 2000 |
    And I have the wheel "Forfeits" open
    When I turn on "A command"
    Then "A command" says "!spin · everyone, once in 5 minutes"
    When I press "Change" on "A command"
    And I fill in:
      | box               | words              |
      | What viewers type | !dare              |
      | Who can use it    | Followers and you  |
      | How often         | Once in 10 minutes |
    And I press "Done"
    Then "A command" says "!dare · followers, once in 10 minutes"
    When I turn on "A channel point reward"
    And I choose "Spin the wheel · 2,000 points" for "The reward that spins it"
    And I press "Done"
    Then "A channel point reward" says "Spin the wheel · 2,000 points"

  @core @viewers/wheel-command-taken
  Scenario Outline: A command word that something else uses
    Given the <thing> answers to "<word>"
    And I have the wheel "Forfeits", with:
      | what      | is    |
      | A command | !spin |
    When I change the wheel "Forfeits" to have:
      | what      | is     |
      | A command | <word> |
    Then I am told '<word> is already used by <owner>.'
    And the wheel "Forfeits" is as I left it

    Examples:
      | thing                 | word   | owner                     |
      | wheel "Dares"         | !dare  | the wheel "Dares"         |
      | command "!dare"       | !dare  | the command !dare         |
      | counter "Dares taken" | !dare  | the counter "Dares taken" |
      | game "Slots"          | !slots | the game Slots            |

  @core @58/spin-from-chat @58/say-it-in-chat @viewers/wheel-command-wait
  Scenario: Viewers spin it in turn, and I never wait
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits", with:
      | what           | is                                  |
      | A command      | !spin · everyone, once in 5 minutes |
      | Say it in chat | on                                  |
    And chance picks "No armour, No sprinting" for "Forfeits"
    When Kettle_Kat says "!spin" in chat
    Then on stream, "Wheel" has:
      | what | is         |
      | Who  | Kettle_Kat |
    And nothing is said in chat
    When the wheel "Forfeits" lands on "No armour"
    Then ShowSteward says "Kettle_Kat spun the wheel: No armour!" in chat
    When 4 minutes pass
    And Rookwood says "!spin" in chat
    And 10 seconds pass
    Then nothing is said in chat
    When 1 minute passes
    And Rookwood says "!spin" in chat
    And the wheel "Forfeits" lands on "No sprinting"
    Then ShowSteward says "Rookwood spun the wheel: No sprinting!" in chat
    When I say "!spin" in chat
    Then the wheel "Forfeits" spins 3 times

  @core @viewers/wheel-command-who
  Scenario Outline: Who can spin a wheel that is for subscribers
    Given I have the wheel "Forfeits", with:
      | what      | is                              |
      | A command | !spin · subs, once in 5 minutes |
    When <who> says "!spin" in chat
    Then the wheel "Forfeits" spins <times> times

    Examples:
      | who        | times |
      | Kettle_Kat | 0     |
      | SubSam     | 1     |
      | VipVera    | 1     |
      | ModMina    | 1     |

  @core @viewers/wheel-own-chat-line
  Scenario: The result in my own words, or not in chat at all
    Given I have the wheel "Forfeits", with:
      | what           | is                                  |
      | A command      | !spin · everyone, once in 5 minutes |
      | Say it in chat | {user} must play with: {result}     |
    And chance picks "No armour, No sprinting" for "Forfeits"
    When Kettle_Kat says "!spin" in chat
    And the wheel "Forfeits" lands on "No armour"
    Then ShowSteward says "Kettle_Kat must play with: No armour" in chat
    And Activity says "Kettle_Kat spun Forfeits: No armour"
    When I change the wheel "Forfeits" to have:
      | what           | is  |
      | Say it in chat | off |
    And I press "Spin Forfeits"
    And the wheel "Forfeits" lands on "No sprinting"
    Then nothing is said in chat
    And Activity says "You spun Forfeits: No sprinting"

  @core @58/landed-choice-off @viewers/wheel-reset
  Scenario: Each choice comes up once, until I put them back
    Given I have the wheel "Forfeits", with:
      | what                                    | is                      |
      | Choices                                 | No armour, No sprinting |
      | Take that choice off until you reset it | on                      |
    And chance picks "No armour" for "Forfeits"
    When I press "Spin Forfeits"
    And the wheel "Forfeits" lands on "No armour"
    Then the wheel "Forfeits" has:
      | what    | is                            |
      | Choices | No armour (off), No sprinting |
    When I press "Spin Forfeits"
    Then the wheel "Forfeits" lands on "No sprinting"
    When I press "Spin Forfeits"
    Then I am told "Every choice on Forfeits has been taken off. Reset it in Wheels first."
    When I press "Reset"
    Then the wheel "Forfeits" has:
      | what    | is                      |
      | Choices | No armour, No sprinting |

  @screen @viewers/wheel-reset-said
  Scenario: Putting the choices back on the wheel's page
    Given I have the wheel "Forfeits", with:
      | what    | is                                                              |
      | Choices | No armour (off), One heart (off), Swap keys (off), No sprinting |
    When I open the wheel "Forfeits"
    Then "Choice 1" says "Off"
    When I choose "Reset" in the menu of "More"
    Then I am told "Every choice is back on Forfeits"
    And the page doesn't say "Off"
    When I open "More"
    Then I can't press "Reset", as "No choice is taken off"
