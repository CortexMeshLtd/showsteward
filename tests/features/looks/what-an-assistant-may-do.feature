Feature: I choose what an assistant may do

  @core @32a/permissions-refuse @looks/what-each-permission-allows
  Scenario Outline: An assistant can do only what I let it
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | <and>      |
    And OBS has the scenes:
      | scene | sources |
      | Live  |         |
    When my assistant asks to "<do something>"
    Then what my assistant asked for <is it> done
    And the AI assistants page lists:
      | line   | note   |
      | <line> | <note> |

    Examples:
      | and                | do something                  | is it | line                               | note    |
      | nothing else       | Read the animation list       | is    | Read the animation list            |         |
      | nothing else       | Make an animation             | isn't | Asked to create an animation       | Refused |
      | nothing else       | Add the !discord command      | isn't | Asked to save a command            | Refused |
      | Set up             | Add the !discord command      | is    | Added the !discord command         |         |
      | Set up             | Switch OBS to the scene Live  | isn't | Asked to switch the OBS scene      | Refused |
      | Control the stream | Switch OBS to the scene Live  | is    | Switched OBS to "Live"             |         |
      | Control the stream | Time out Kettle_Kat           | isn't | Asked to time out a viewer         | Refused |
      | Set up             | Build a scene in OBS          | isn't | Asked to build in OBS              | Refused |
      | Set up             | Suggest HTML for the goal bar | isn't | Asked to suggest HTML for a widget | Refused |

  @core @looks/told-it-isnt-allowed
  Scenario: A refused assistant is told which permission it needs, and suggests nothing
    Given the theme "My Marquee" is on stream
    And my assistant is connected, and may:
      | permission |
      | Look       |
    When my assistant asks to "Make an animation"
    Then my assistant is told:
      | words                                                            |
      | ShowSteward has not given this assistant the "Set up" permission |
    When my assistant suggests HTML for "Goal bar"
    Then my assistant is told:
      | words                                                                                         |
      | ShowSteward has not given this assistant the "Suggest HTML for widgets and alerts" permission |
    And a suggestion for "Goal bar" isn't waiting for me

  @core @looks/rule-beyond-its-permissions
  Scenario Outline: A rule that does more than the assistant may do always asks me first
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And "Ask me first before costly actions" is <on or off>
    When my assistant asks to 'Add the rule "Follow to Live"', with:
      | what | is                             |
      | When | somebody follows               |
      | Do   | switch OBS to the scene "Live" |
    Then I am asked:
      | question                      | why                                                     |
      | Add the rule "Follow to Live" | You have not given this assistant "Control the stream". |
    And there is no rule "Follow to Live"
    When I answer "<answer>"
    Then the rule "Follow to Live" <is it> there
    And my assistant is told "<told>"

    Examples:
      | on or off | answer  | is it | told                                   |
      | on        | Not now | isn't | so it was not done                     |
      | off       | Not now | isn't | so it was not done                     |
      | on        | Allow   | is    | The streamer allowed this on their PC. |

  @screen @32a/suggest-looks-permission @looks/permissions-saved
  Scenario: Suggesting HTML is off until I turn it on, needs "Set up", and counts once I press "Done"
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And I am on the AI assistants page
    When I press "Permissions"
    Then "Suggest HTML for widgets and alerts" is off
    And "Suggest HTML for widgets and alerts" is right under "Set up"
    When I turn off "Set up"
    Then "Suggest HTML for widgets and alerts" is off
    And I can't press "Suggest HTML for widgets and alerts"
    When I press the key "Escape"
    Then nothing is saved
    When I press "Permissions"
    And I turn off "Set up"
    And I press "Done"
    Then ShowSteward is asked to "change what my assistant may do", with:
      | what   | is  |
      | Set up | off |

  @core @looks/only-while-open-on-screen
  Scenario: An assistant that may only work while I can see ShowSteward
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And "Only while ShowSteward is open on screen" is on
    And the dashboard is open
    When my assistant asks to "Add the !discord command"
    Then the command "!discord" is on
    When I close every window of ShowSteward
    And my assistant asks to "Add the !lurk command"
    Then there is no command "!lurk"
    And my assistant is told "The streamer only allows this while ShowSteward is open on screen, and it is closed to the tray."

  @core @looks/keys-and-sign-ins-never-shown
  Scenario: An assistant never sees my sign-ins
    Given I am signed in to Twitch
    And my assistant is connected, and may:
      | permission |
      | everything |
    When my assistant reads everything it may
    Then my assistant gets no sign-in, password or key
