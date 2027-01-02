Feature: The pre-show check looks at OBS, my title, my music and my services

  Rule: OBS

    @core @53/obs-closed @show/obs-opened-again
    Scenario: Closing OBS is one red line for all of it, and once it is open only the microphone is asked for
      Given everything the pre-show check looks at is fine
      And the song "Cosy Cabin" is in my folder "Music"
      When I run the pre-show check
      Then the pre-show check says "You are ready"
      When OBS closes
      Then the pre-show check says:
        | line           | why                                                                    | colour | button   |
        | OBS isn't open | The scenes, microphone, overlay and music can't be checked until it is | red    | Open OBS |
      And the pre-show check has no other line about OBS
      When OBS opens
      Then the pre-show check doesn't say "OBS isn't open"
      And the pre-show check says:
        | line                                        | button |
        | Your microphone hasn't been listened to yet | Listen |

    @by-hand @to-build @show/my-real-obs-closed-and-opened
    Scenario: With my real OBS
      Given the check said I am ready, and I closed OBS
      When I press "Open OBS"
      Then my OBS opens, and the check asks for my microphone again

    @core @53/show-scenes @show/missing-scene-made-meanwhile @show/panic-scene-is-checked-too
    Scenario: A scene my show or my panic button needs and OBS doesn't have is named, until I make it
      Given my show "Friday" has the parts:
        | part   | scene  |
        | Chat   | Chat   |
        | Ending | Ending |
      And my panic button switches to the scene "Old BRB"
      And OBS has the scenes:
        | scene |
        | Chat  |
      When I run the pre-show check
      Then the pre-show check says:
        | line                                  | why                      | colour | button         |
        | The scene "Ending" isn't in OBS       | This show switches to it | red    | Open the show  |
        | The panic button's scene isn't in OBS | It switches to "Old BRB" | amber  | Choose another |
      When I add the scene "Ending" in OBS
      Then the pre-show check doesn't say 'The scene "Ending" isn't in OBS'

  Rule: Title and category

    @core @53/same-title-as-last @show/title-the-show-will-set @show/show-sets-last-times-title @show/title-on-the-day-after
    Scenario Outline: The check looks at the title and category viewers will read
      Given my title on my last stream was "Nether tonight!"
      And my title is "<my title>"
      And my category is "<my category>"
      And the first part of my show sets the title "<the show sets>"
      When I run the pre-show check
      Then the pre-show check says:
        | line   | colour   | button   |
        | <line> | <colour> | <button> |

      Examples:
        | my title        | my category | the show sets   | line                                 | colour | button        |
        | Nether tonight! | Minecraft   |                 | The title is the same as last time   | amber  | Change        |
        | Boss fight      |             |                 | Your stream has no category          | red    | Add           |
        |                 | Minecraft   |                 | Your stream has no title             | red    | Add           |
        |                 |             |                 | Your stream has no title or category | red    | Add           |
        | Nether tonight! | Minecraft   | Boss fight      | Title and category are set           | green  |               |
        | Boss fight      | Minecraft   | Nether tonight! | The title is the same as last time   | amber  | Open the show |

    @screen @show/change-the-title-from-the-check
    Scenario: Change opens Stream info, and a new title puts the line right
      Given I have the show "Friday"
      And the pre-show check says "The title is the same as last time"
      And I am on the dashboard
      When I press "Change"
      Then "Stream info" opens
      When I type "Boss fight" in "Title"
      And I press "Save"
      Then the pre-show check doesn't say "The title is the same as last time"

  Rule: Music and the services I use

    @core @show/music-check-only-when-used
    Scenario: Music is only looked at when I use it
      Given I have the show "Friday"
      And I have no music of my own
      When I run the pre-show check
      Then the pre-show check says nothing about "music"
      When I play "Cosy Cabin"
      And the source "ShowSteward Music" is muted in OBS
      And I run the pre-show check
      Then the pre-show check says "Your music is muted in OBS"
      When I change the part "Starting soon" to have:
        | what  | is            |
        | Music | Cosy building |
      And the source "ShowSteward Music" is deleted in OBS
      And I run the pre-show check
      Then the pre-show check says:
        | line                    | button |
        | Your music isn't in OBS | Repair |

    @core @show/donation-services-are-checked @show/twitch-sends-no-events
    Scenario Outline: Each service I use has a line
      Given <how it is>
      When I run the pre-show check
      Then the pre-show check says:
        | line   | colour   | button   |
        | <line> | <colour> | <button> |

      Examples:
        | how it is                          | line                        | colour | button         |
        | I am not signed in to Twitch       | Twitch isn't connected      | red    | Connect Twitch |
        | Twitch sends ShowSteward no events | Twitch isn't sending events | amber  | Look again     |
        | Ko-fi is connected                 | Ko-fi is connected          | green  |                |
        | Ko-fi wants me to connect it again | Ko-fi needs you             | amber  | Open it        |
