Feature: An assistant changes my set-up and I can take it back

  Background:
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And "Ask me first" is on

  @core @73/quotes-wait-half-a-minute
  Scenario: A changed setting goes back, but never over a change of my own
    Given "Wait between quotes" is set to "10"
    When my assistant asks to "Change the quote book's settings", with:
      | what                | is |
      | Wait between quotes | 30 |
    Then "Wait between quotes" is set to "30"
    And the AI assistants page lists:
      | line                              | buttons       |
      | Changed the quote book's settings | Open and Undo |
    When ShowSteward restarts
    And I undo "Changed the quote book's settings"
    Then "Wait between quotes" is set to "10"
    When my assistant asks to "Change the quote book's settings", with:
      | what                | is |
      | Wait between quotes | 30 |
    And I set "Wait between quotes" to "45"
    And I undo "Changed the quote book's settings"
    Then "Wait between quotes" is set to "45"
    And I am told "The quote book's settings have changed since then, so undoing this would lose that change."

  @core @73/animation-and-rule-one-line
  Scenario: An animation and the rule that plays it are one line, with one Undo
    When my assistant asks to "Create an animation", with:
      | what | is         |
      | Name | Fart cloud |
    And my assistant asks to "Save a rule", with:
      | what  | is                                 |
      | Name  | Fart                               |
      | When  | Somebody follows                   |
      | Plays | Fart cloud, with the sound Airhorn |
    Then I am asked:
      | question            | why                                                |
      | Add the rule "Fart" | "Fart cloud" is an animation with HTML of its own, |
    When I answer "Allow"
    Then the AI assistants page lists:
      | line                                                        | note                                     | buttons       |
      | Created the animation "Fart cloud" with the sound "Airhorn" | Animation, rule and sound added together | Open and Undo |
    When ShowSteward restarts
    And I undo 'Created the animation "Fart cloud" with the sound "Airhorn"'
    Then I am told "All of it was undone."
    And there is no rule "Fart"
    And there is no animation "Fart cloud"

  @core @assistants/undo-only-part
  Scenario: Undo says so when it can't take back all of it
    Given the AI assistants page lists:
      | line                                                        | note                                     | buttons       |
      | Created the animation "Fart cloud" with the sound "Airhorn" | Animation, rule and sound added together | Open and Undo |
    And I changed the animation "Fart cloud" to have:
      | what   | is        |
      | Length | 6 seconds |
    When I undo 'Created the animation "Fart cloud" with the sound "Airhorn"'
    Then the animation "Fart cloud" is as I left it
    And I am told "Some of it was undone, but not all: This animation has changed since then, so undoing this would lose that change."

  @core @73/fart-reward-one-line
  Scenario: A channel point reward and all it plays are one line, with one Undo
    Given I am signed in to Twitch
    And my channel is an Affiliate
    When my assistant asks to "Create a channel point reward", with:
      | what  | is                                    |
      | Name  | Fart                                  |
      | Cost  | 500                                   |
      | Plays | Fart cloud, with the sound Fart noise |
    And I answer "Allow"
    Then Twitch is sent:
      | what       | is         |
      | New reward | Fart       |
      | Cost       | 500 points |
    And the AI assistants page lists:
      | line                                                                                                            | buttons       |
      | Created the channel point reward "Fart" (500 points) with the animation "Fart cloud" and the sound "Fart noise" | Open and Undo |
    When I undo 'Created the channel point reward "Fart" (500 points) with the animation "Fart cloud" and the sound "Fart noise"'
    Then Twitch is sent:
      | what           | is   |
      | Reward deleted | Fart |
    And there is no channel reward "Fart"
    And there is no rule "Fart"

  @core @73/command-group-undone
  Scenario: A new command group and switching it off are one line, with one Undo
    Given I have the command "!lurk"
    When my assistant asks to "Save a command group", with:
      | what     | is         |
      | Name     | Chat games |
      | Commands | !lurk      |
    And my assistant asks to 'Switch the command group "Chat games" off'
    Then the command group "Chat games" has:
      | what           | is    |
      | On             | off   |
      | Commands in it | !lurk |
    And the AI assistants page lists:
      | line                                | buttons       |
      | Made the command group "Chat games" | Open and Undo |
    When I undo 'Made the command group "Chat games"'
    Then I am told "All of it was undone."
    And there is no command group "Chat games"
    And the command "!lurk" has:
      | what  | is   |
      | Group | None |

  @core @assistants/group-delete-asks
  Scenario: Deleting a command group asks me first, and it can come back
    Given I have the command group "Chat games", with:
      | what           | is    |
      | Commands in it | !lurk |
    When my assistant asks to 'Delete the command group "Chat games"'
    Then I am asked 'Delete the command group "Chat games"'
    And the command group "Chat games" is as I left it
    When I answer "Allow"
    Then there is no command group "Chat games"
    When I undo 'Deleted the command group "Chat games"'
    Then I am told 'The group "Chat games" is back.'
    And the command group "Chat games" is as I left it

  @core @assistants/safety-settings-ask
  Scenario Outline: My assistant asks before it can <request>, as it may not moderate my chat
    When my assistant asks to "<request>"
    Then I am asked:
      | question  | why   |
      | <request> | <why> |
    And nothing is saved
    When I answer "Not now"
    Then my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |
    And nothing is saved

    Examples:
      | request                          | why                                                                 |
      | Change the panic button's set-up | It changes what the panic button does when you need it.             |
      | Change the chat filters          | It changes which chat messages are held back or hidden.             |
      | Set Ctrl+Shift+M as a hotkey     | A hotkey works in every program on this PC, whatever you are doing. |

  @core @assistants/ways-round-ask
  Scenario Outline: My assistant can't get round what it may not do: <request>
    Given OBS is connected
    And I have the rule "Brb", with:
      | step                  |
      | Switch OBS scene: BRB |
    And I turned off the rule "Brb"
    And "Ask me first" is off
    When my assistant asks to '<request>'
    Then I am asked:
      | why   |
      | <why> |
    And nothing is saved
    When I answer "Not now"
    Then nothing is saved

    Examples:
      | request                                             | why                                                                                                           |
      | Switch on the rule "Brb"                            | switch OBS to the scene "BRB". You have not given this assistant "Control the stream".                         |
      | Save a rule that runs the rule "Brb"                | switch OBS to the scene "BRB". You have not given this assistant "Control the stream".                         |
      | Save a rule that shows the file "secret.png" in OBS | show the file "C:\\secret.png" in "Logo" in OBS. That always needs your yes.                                   |

  @core @assistants/outside-steps-wait-for-my-look
  Scenario Outline: What my assistant sends out of ShowSteward waits until I have looked at it: <step>
    When my assistant asks to "Save a rule", with:
      | what | is               |
      | Name | Tell them        |
      | When | Somebody follows |
      | Does | <step>           |
    Then I am asked:
      | why                                         |
      | once you have checked it in the rule editor |
    When I answer "Allow"
    Then the rule "Tell them" needs a look
    When Kettle_Kat follows me
    Then nothing is sent out of ShowSteward
    When I check the rule "Tell them" in the rule editor and save it
    And Rookwood follows me
    Then it is sent out of ShowSteward once

    Examples:
      | step                                           |
      | Send a web request to https://example.com/hook |
      | Run the Home Assistant script "Party"          |
      | Post "Live now" to Discord                     |
