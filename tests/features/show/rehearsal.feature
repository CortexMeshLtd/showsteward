Feature: Rehearsing a show

  Background:
    Given I am not live
    And everything the pre-show check looks at is fine
    And my show "Friday" has the parts:
      | part          | scene         |
      | Starting soon | Starting soon |
      | Chat          | Chat          |
      | Gameplay      | Gameplay      |
      | Ending        | Ending        |

  Rule: Starting it

    @screen @62/where-rehearse-is @show/how-busy-is-the-audience @show/what-each-busyness-means @show/not-now-rehearses-nothing
    Scenario: Rehearse is beside Start show, and asks how busy the audience is
      Given I am on the dashboard
      When I open the Test menu
      Then the Test menu has no "Rehearse"
      When I press "Rehearse" beside "Start show"
      Then I am asked "Rehearse Friday?"
      And "How busy" is set to "Normal"
      And the page says "Your alerts and scenes play in OBS, so don't go live until you are done."
      And "How busy" says for each:
        | choice | says                                                                            |
        | Quiet  | A chat message now and then, and the odd follow.                                |
        | Normal | A few chat messages a minute, a follow now and then, a sub or two and one raid. |
        | Busy   | Chat moving fast, with follows, subs, gifts, donations and one raid.            |
      When I answer "Not now"
      Then no rehearsal is running
      And no show is running

    @screen @show/rehearse-from-the-test-menu
    Scenario: Without a running order, Rehearse is in the Test menu
      Given I deleted the show "Friday"
      And I am on the dashboard
      When I open the Test menu
      Then I can press "Rehearse"
      And the Running order panel has no "Rehearse"
      When I start a rehearsal
      And I open the Test menu
      Then the Test menu has no "Rehearse"

    @journey @show/rehearsal-stripes-in-every-window @62/stripes-and-title @show/end-rehearsal-from-any-window @show/studio-bar-has-one-button
    Scenario Outline: Every window says that it is a rehearsal, and can end it
      Given <window> is open
      When I start a rehearsal
      Then the Rehearsal bar is striped
      And the Rehearsal bar says "<words>"
      And <title>
      When I press "End rehearsal"
      Then no rehearsal is running
      And no window has the Rehearsal bar

      Examples:
        | window            | words                                                             | title                                       |
        | the dashboard     | Rehearsal Nothing goes to Twitch. The people in chat are pretend. | the title of the window ends in "Rehearsal" |
        | the Studio        | Rehearsal Nothing goes to Twitch. The people in chat are pretend. | the title of the window ends in "Rehearsal" |
        | the compact strip | Rehearsal                                                         | the window has no title                     |

    @core @show/rehearsal-refused
    Scenario Outline: When I can't rehearse, it says why
      Given <how it is>
      When I start a rehearsal
      Then I am told <words>
      And no rehearsal is running

      Examples:
        | how it is                                     | words                                                                 |
        | my stream started                             | "Your stream is live, so you can't rehearse now."                     |
        | the show is in the part "Chat"                | "A show is running. End it before you rehearse."                      |
        | I took all the parts out of the show "Friday" | '"Friday" has no parts yet. Add one in the Studio, on Running order.' |

  Rule: Ending it

    @core @show/rehearsal-ends-with-its-show @show/show-ends-with-its-rehearsal @show/rehearsal-never-goes-live
    Scenario: The show starts without going live, and it and its rehearsal end together, whichever I end
      Given "Start show also goes live in OBS" is on
      When I start a rehearsal
      Then I am not asked anything
      And the show is in the part "Starting soon"
      And the scene on air is "Starting soon"
      And OBS is told to "Start Streaming" 0 times
      When I press "End show"
      And I answer "End show"
      Then no rehearsal is running
      When I start a rehearsal
      And I press "Next"
      And I end the rehearsal
      Then no show is running
      And Activity says 'The rehearsal of the show "Friday" ended.'

    @core @show/rehearsal-whose-show-never-starts
    Scenario: Not now to its show ends the rehearsal too
      Given the source "Mic/Aux" is muted in OBS
      When I start a rehearsal
      Then I am asked "Not quite ready"
      When I answer "Not now"
      Then no rehearsal is running
      And no show is running
      And I am not told "That was the rehearsal"

    @core @show/rehearse-without-a-show @show/show-started-during-a-rehearsal @62/going-live-ends-it @show/told-that-live-ended-it
    Scenario: Going live ends the rehearsal and a show started in it, and the stream starts for real
      Given I have the rule "Hello", with:
        | what         | is               |
        | Runs when    | my stream starts |
        | Says in chat | We are live!     |
      And I deleted the show "Friday"
      And Discord is told when I go live
      When I start a rehearsal
      Then a rehearsal is running
      And pretend viewers chat
      And no show is running
      When I make a show from "A normal stream"
      And I press "Start show"
      Then the show is in the part "Starting soon"
      When my stream starts
      Then I am told "Your stream went live, so the rehearsal ended"
      And no rehearsal is running
      And no show is running
      And ShowSteward says "We are live!" in chat
      When 1 minute passes
      Then Discord has 1 post from me

    @screen @show/no-rehearse-while-live
    Scenario: While I am live there is no Rehearse
      Given I am on the dashboard
      When I press "Start Streaming" in OBS
      Then the page has no "Rehearse"
      When my stream starts
      Then the page has no "Rehearse"
      When I open the Test menu
      Then the Test menu has no "Rehearse"

    @core @62/closed-while-rehearsing @show/crash-while-rehearsing
    Scenario Outline: Closing ShowSteward or a crash ends the rehearsal, and what was pretend is gone
      Given I have the widget "Latest follower"
      And SubSam followed me
      And my donation goal is at £40
      And I started a rehearsal
      When I press "Follow" in the Rehearsal bar
      And I press "Donation" in the Rehearsal bar
      And all the alerts have played
      And <what happens>
      Then no rehearsal is running
      And no show is running
      And Activity says "<words>"
      And on stream, "Latest follower" says "SubSam"
      And my donation goal is at £40

      Examples:
        | what happens         | words                                                                                                       |
        | ShowSteward restarts | The rehearsal ended. What it changed has gone.                                                              |
        | ShowSteward crashes  | A rehearsal was still on when ShowSteward closed. It has ended, and what the pretend audience did has gone. |

    @by-hand @to-build @show/go-live-for-real-while-rehearsing @show/real-chat-stays-empty @show/nothing-arrives-on-twitch-or-discord @show/my-own-overlay-after-a-rehearsal
    Scenario: A rehearsal with my real Twitch, Discord and OBS
      Given my overlay shows a donation goal and my latest follower, and my Twitch chat is open in a browser
      And a rule shouts somebody out, changes my title, starts a poll and posts to Discord, and Discord is told when I go live
      When I rehearse for five minutes, send a message of my own, run the rule and press "Follow" and "Donation"
      Then now and then somebody uses one of my commands, and gets an answer
      And nothing at all arrives in the browser, on my Twitch channel or on Discord
      When I end the rehearsal
      Then the goal and the latest follower are as they were before it
      When I rehearse again, and press "Start Streaming" in OBS
      Then the rehearsal ends at once and says so
      And my real Discord channel has the post that I went live
